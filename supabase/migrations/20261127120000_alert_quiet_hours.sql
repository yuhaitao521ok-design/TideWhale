-- Phase 3: honor `notification_preferences.quiet_hours_*` when evaluating alerts.
--
-- Design: during the quiet window we skip the alert entirely — no trigger and,
-- crucially, no `last_checked_price` update. When the window ends, the stale
-- "last seen" price is compared with the current one, so a crossing that
-- happened overnight is delivered once at the first evaluation after the window
-- (if the price is still beyond the target).
--
-- This avoids the worst failure mode: marking an alert `triggered` while its
-- notification is suppressed, which would silently swallow the alert forever.
--
-- Unknown / empty timezones fail open (never suppress by accident).

create or replace function public.is_quiet_hours(
  p_start time,
  p_end time,
  p_timezone text
)
returns boolean
language plpgsql
stable
set search_path = public
as $$
declare
  local_time time;
begin
  if p_start is null or p_end is null or p_start = p_end then
    return false;
  end if;

  begin
    local_time := (now() at time zone coalesce(nullif(btrim(p_timezone), ''), 'UTC'))::time;
  exception when others then
    return false;
  end;

  if p_start < p_end then
    return local_time >= p_start and local_time < p_end;
  end if;

  -- Window crosses midnight, e.g. 22:30 → 07:00.
  return local_time >= p_start or local_time < p_end;
end;
$$;

comment on function public.is_quiet_hours(time, time, text) is
  'Phase 3: true when the local time (per timezone) falls inside [start, end); overnight safe.';

create or replace function public.evaluate_price_alerts(p_quotes jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  quote_row record;
  alert_row record;
  price_value numeric;
  channels_value text[];
  last_satisfied boolean;
  now_satisfied boolean;
  inserted_id uuid;
  event_minute bigint := floor(extract(epoch from clock_timestamp()) / 60)::bigint;
  evaluated integer := 0;
  quiet_deferred integer := 0;
  triggered jsonb := '[]'::jsonb;
begin
  if p_quotes is null or jsonb_typeof(p_quotes) <> 'array' then
    raise exception 'invalid_quotes';
  end if;

  for quote_row in
    select upper(btrim(item->>'symbol')) as symbol,
           (item->>'price')::numeric as price
    from jsonb_array_elements(p_quotes) as item
  loop
    if quote_row.symbol !~ '^[A-Z0-9.^=-]{1,12}$' then
      continue;
    end if;

    price_value := quote_row.price;
    if price_value is null or price_value <= 0 then
      continue;
    end if;

    for alert_row in
      select
        a.id,
        a.user_id,
        a.symbol,
        a.direction,
        a.target_price,
        a.last_checked_price,
        a.note,
        coalesce(p.email_enabled, true) as email_enabled,
        coalesce(p.push_enabled, false) as push_enabled,
        p.quiet_hours_start,
        p.quiet_hours_end,
        p.timezone
      from public.price_alerts a
      left join public.notification_preferences p on p.user_id = a.user_id
      where a.status = 'active' and a.symbol = quote_row.symbol
      for update of a
    loop
      -- Quiet hours: do not trigger AND do not advance last_checked_price, so the
      -- crossing is evaluated again right after the window (see file header).
      if public.is_quiet_hours(
        alert_row.quiet_hours_start,
        alert_row.quiet_hours_end,
        alert_row.timezone
      ) then
        quiet_deferred := quiet_deferred + 1;
        continue;
      end if;

      evaluated := evaluated + 1;

      last_satisfied := case
        when alert_row.last_checked_price is null then null
        when alert_row.direction = 'above'
          then alert_row.last_checked_price >= alert_row.target_price
        else alert_row.last_checked_price <= alert_row.target_price
      end;

      now_satisfied := case
        when alert_row.direction = 'above' then price_value >= alert_row.target_price
        else price_value <= alert_row.target_price
      end;

      if last_satisfied is false and now_satisfied then
        channels_value := '{}'::text[];
        if alert_row.email_enabled then
          channels_value := channels_value || 'email'::text;
        end if;
        if alert_row.push_enabled then
          channels_value := channels_value || 'push'::text;
        end if;

        inserted_id := null;
        insert into public.alert_events (alert_id, user_id, price, channels, dedupe_key)
        values (
          alert_row.id,
          alert_row.user_id,
          price_value,
          channels_value,
          alert_row.id::text || ':' || event_minute::text
        )
        on conflict (dedupe_key) do nothing
        returning id into inserted_id;

        if inserted_id is not null then
          update public.price_alerts a
          set status = 'triggered',
              triggered_at = now(),
              triggered_price = price_value,
              last_checked_price = price_value,
              last_checked_at = now()
          where a.id = alert_row.id;

          triggered := triggered || jsonb_build_object(
            'eventId', inserted_id,
            'alertId', alert_row.id,
            'userId', alert_row.user_id,
            'symbol', alert_row.symbol,
            'direction', alert_row.direction,
            'targetPrice', alert_row.target_price,
            'price', price_value,
            'note', alert_row.note,
            'channels', channels_value
          );
          continue;
        end if;
      end if;

      update public.price_alerts a
      set last_checked_price = price_value,
          last_checked_at = now()
      where a.id = alert_row.id;
    end loop;
  end loop;

  return jsonb_build_object(
    'evaluated', evaluated,
    'quietDeferred', quiet_deferred,
    'triggered', triggered,
    'minute', event_minute
  );
end;
$$;

comment on function public.evaluate_price_alerts(jsonb) is
  'Phase 3: record checked prices, defer during quiet hours, emit alert_events on crossing.';

revoke all on function public.is_quiet_hours(time, time, text) from public, anon, authenticated;
revoke all on function public.evaluate_price_alerts(jsonb) from public, anon, authenticated;
grant execute on function public.is_quiet_hours(time, time, text) to service_role;
grant execute on function public.evaluate_price_alerts(jsonb) to service_role;

notify pgrst, 'reload schema';
