-- 提醒同步 RPC 加固（2026-11-29）。
--
-- 背景：`data-insider:alerts:v1`（匿名/本地提醒）不区分账号，同一浏览器换账号后，
-- 新账号会继承另一个账号的提醒（连对方的 uuid 一起）。上行时 `insert ... on conflict (id)
-- do update` 会去更新别人的行，RLS 的 UPDATE 分支拒绝，Postgres 报：
--
--   ERROR: new row violates row-level security policy (USING expression) for table "price_alerts"
--   SQLSTATE 42501
--
-- 于是界面只剩「提醒保存失败」，而且这份坏数据会一直留在本地，永远同步不成功。
--
-- 处理：
--   1. 改成 SECURITY DEFINER（内部所有 DML 都显式限定 user_id = auth.uid()），
--      不再让 RLS 的 UPDATE 分支把整次同步顶掉；
--   2. 入参里若出现「属于别人」的 id，改用 gen_random_uuid() 插入——既不会碰别人的行，
--      也不会丢掉用户自己的提醒（前端随后会用返回值纠正本地 id）。
--
-- 权限：只允许 authenticated / service_role 调用（匿名浏览器不能碰）。

create or replace function public.replace_my_alerts(p_alerts jsonb)
returns jsonb
language plpgsql
security definer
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

  -- 必须与 lib/alerts.ts 的 MAX_ALERTS 和 API 侧校验保持一致
  if jsonb_array_length(incoming) > 30 then
    raise exception 'too_many_alerts';
  end if;

  if octet_length(incoming::text) > 16384 then
    raise exception 'alerts_too_large';
  end if;

  -- 删掉本次没有出现的自家提醒（连带 alert_events，符合预期）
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
    -- 冲突 id 属于别人时换新 id，避免 RLS 拒绝或覆盖他人数据
    case
      when exists (
        select 1
          from public.price_alerts x
         where x.id = (item->>'id')::uuid
           and x.user_id <> uid
      ) then gen_random_uuid()
      else (item->>'id')::uuid
    end,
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
        triggered_price = excluded.triggered_price,
        updated_at = now()
    -- 永不让一个账号覆盖另一个账号的行
    where public.price_alerts.user_id = uid;

  return public.alerts_payload(uid);
end;
$$;

comment on function public.replace_my_alerts(jsonb) is
  'Phase 1c: replace the caller''s alerts. SECURITY DEFINER (all DML scoped to auth.uid()); foreign ids are remapped.';

revoke all on function public.replace_my_alerts(jsonb) from public, anon;
revoke all on function public.replace_my_alerts(jsonb) from authenticated;
grant execute on function public.replace_my_alerts(jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
