-- Phase 2: server-side price alert evaluation.
--
-- The browser still evaluates alerts while the page is open (Phase 1c). This
-- function lets the scheduled jobs Worker evaluate the same rule with the
-- service role, so alerts fire even when nobody has the page open.
--
-- Crossing rule mirrors lib/alerts.ts (`isAlertCrossed` + the in-page "seen"
-- state): trigger only when the previous observed price did NOT satisfy the
-- target and the current price does. A null `last_checked_price` only records
-- the price — the first observation never fires.
--
-- Idempotency: one event per alert per minute (`dedupe_key`), so overlapping
-- cron runs or queue retries can never send the same notification twice.
-- Both functions are service-role only; they are revoked from anon/authenticated.

create or replace function public.active_alert_symbols()
returns text[]
language sql
security invoker
stable
set search_path = public
as $$
  select coalesce(array_agg(distinct a.symbol order by a.symbol), array[]::text[])
  from public.price_alerts a
  where a.status = 'active';
$$;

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
        coalesce(p.push_enabled, false) as push_enabled
      from public.price_alerts a
      left join public.notification_preferences p on p.user_id = a.user_id
      where a.status = 'active' and a.symbol = quote_row.symbol
      for update of a
    loop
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
        channels_value := array[]::text[];
        if alert_row.email_enabled then
          channels_value := channels_value || 'email';
        end if;
        if alert_row.push_enabled then
          channels_value := channels_value || 'push';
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
    'triggered', triggered,
    'minute', event_minute
  );
end;
$$;

comment on function public.active_alert_symbols() is
  'Phase 2: distinct symbols of active price alerts (jobs Worker, service role only).';
comment on function public.evaluate_price_alerts(jsonb) is
  'Phase 2: record checked prices, emit alert_events on crossing, return triggered alerts.';

revoke all on function public.active_alert_symbols() from public, anon, authenticated;
revoke all on function public.evaluate_price_alerts(jsonb) from public, anon, authenticated;
grant execute on function public.active_alert_symbols() to service_role;
grant execute on function public.evaluate_price_alerts(jsonb) to service_role;

notify pgrst, 'reload schema';
