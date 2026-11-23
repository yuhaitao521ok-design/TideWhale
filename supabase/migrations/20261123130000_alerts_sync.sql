-- Phase 1c: sync price alert definitions across devices.
--
-- Price alerts live in the table created by Phase 0 (public.price_alerts, RLS
-- "own rows"). The client keeps a tiny list (<= 30), so the API replaces the
-- whole set instead of exposing per-row CRUD: rows missing from the payload are
-- deleted (their alert_events cascade), rows present are upserted by id.
--
-- Trigger evaluation still happens in the browser (Phase 2 moves it to the jobs
-- Worker); this migration only stores definitions plus the triggered state.

create or replace function public.alerts_payload(p_user_id uuid)
returns jsonb
language sql
security invoker
stable
set search_path = public
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', a.id,
        'symbol', a.symbol,
        'direction', a.direction,
        'targetPrice', a.target_price,
        'status', a.status,
        'triggeredAt', a.triggered_at,
        'triggeredPrice', a.triggered_price,
        'createdAt', a.created_at
      )
      order by a.created_at
    ),
    '[]'::jsonb
  )
  from public.price_alerts a
  where a.user_id = p_user_id;
$$;

create or replace function public.get_my_alerts()
returns jsonb
language plpgsql
security invoker
stable
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;

  return public.alerts_payload(uid);
end;
$$;

create or replace function public.replace_my_alerts(p_alerts jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  incoming jsonb := coalesce(p_alerts, '[]'::jsonb);
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;

  if jsonb_typeof(incoming) <> 'array' then
    raise exception 'invalid_alerts';
  end if;

  -- Must match lib/alerts.ts MAX_ALERTS and the API-side guard.
  if jsonb_array_length(incoming) > 30 then
    raise exception 'too_many_alerts';
  end if;

  if octet_length(incoming::text) > 16384 then
    raise exception 'alerts_too_large';
  end if;

  -- Drop alerts the client no longer has (removing an alert also removes its
  -- alert_events, which is the intended behaviour).
  delete from public.price_alerts a
  where a.user_id = uid
    and a.id not in (
      select (item->>'id')::uuid
      from jsonb_array_elements(incoming) as item
    );

  insert into public.price_alerts (
    id,
    user_id,
    symbol,
    direction,
    target_price,
    status,
    triggered_at,
    triggered_price,
    created_at
  )
  select
    (item->>'id')::uuid,
    uid,
    item->>'symbol',
    item->>'direction',
    (item->>'targetPrice')::numeric,
    coalesce(nullif(item->>'status', ''), 'active'),
    nullif(item->>'triggeredAt', '')::timestamptz,
    nullif(item->>'triggeredPrice', '')::numeric,
    coalesce(nullif(item->>'createdAt', '')::timestamptz, now())
  from jsonb_array_elements(incoming) as item
  on conflict (id) do update
    set symbol = excluded.symbol,
        direction = excluded.direction,
        target_price = excluded.target_price,
        status = excluded.status,
        triggered_at = excluded.triggered_at,
        triggered_price = excluded.triggered_price
    -- Never let one account overwrite another account's row.
    where public.price_alerts.user_id = uid;

  return public.alerts_payload(uid);
end;
$$;

comment on function public.get_my_alerts() is
  'Phase 1c: list the signed-in user price alerts.';
comment on function public.replace_my_alerts(jsonb) is
  'Phase 1c: atomically replace the signed-in user alert set (delete missing, upsert by id).';
comment on function public.alerts_payload(uuid) is
  'Phase 1c: uniform JSON payload for price alerts.';
