-- Phase 1c: sync the research symbol pool across devices.
--
-- public.research_pools / research_pool_items exist since Phase 0 and the
-- sign-up trigger already creates a default `My Research` pool per workspace.
-- This migration adds read/replace RPCs for that default pool only; multiple
-- pools + picker UI stay in Phase 3. All functions are SECURITY INVOKER so RLS
-- still decides what the signed-in user may touch.

create or replace function public.research_pool_payload(p_pool_id uuid)
returns jsonb
language sql
security invoker
stable
set search_path = public
as $$
  select jsonb_build_object(
    'id', p.id,
    'name', p.name,
    'version', p.version,
    'symbols', coalesce(
      (
        select jsonb_agg(i.symbol order by i.sort_order, i.added_at)
        from public.research_pool_items i
        where i.pool_id = p.id
      ),
      '[]'::jsonb
    )
  )
  from public.research_pools p
  where p.id = p_pool_id;
$$;

create or replace function public.get_my_research_pool()
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  ws_id uuid := public.my_workspace_id();
  target_pool uuid;
begin
  select p.id into target_pool
  from public.research_pools p
  where p.workspace_id = ws_id and p.is_default
  limit 1;

  if target_pool is null then
    select p.id into target_pool
    from public.research_pools p
    where p.workspace_id = ws_id
    order by p.sort_order, p.created_at
    limit 1;
  end if;

  if target_pool is null then
    insert into public.research_pools (workspace_id, name, is_default, created_by)
    values (ws_id, 'My Research', true, uid)
    returning id into target_pool;
  end if;

  return public.research_pool_payload(target_pool);
end;
$$;

create or replace function public.replace_my_research_pool(
  p_symbols jsonb,
  p_expected_version integer
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  ws_id uuid := public.my_workspace_id();
  incoming jsonb := coalesce(p_symbols, '[]'::jsonb);
  target_pool uuid;
  row_version integer;
  clean_symbol text;
  seen_symbols text[] := array[]::text[];
  sort_index integer := 0;
begin
  if jsonb_typeof(incoming) <> 'array' then
    raise exception 'invalid_pool';
  end if;

  -- Must match MAX_RESEARCH_SYMBOLS in lib/research-pool-cloud.ts.
  if jsonb_array_length(incoming) > 100 then
    raise exception 'too_many_symbols';
  end if;

  if octet_length(incoming::text) > 8192 then
    raise exception 'pool_too_large';
  end if;

  select p.id, p.version into target_pool, row_version
  from public.research_pools p
  where p.workspace_id = ws_id and p.is_default
  for update;

  if target_pool is null then
    insert into public.research_pools (workspace_id, name, is_default, created_by)
    values (ws_id, 'My Research', true, uid)
    returning id, version into target_pool, row_version;
  end if;

  if p_expected_version is not null and p_expected_version <> row_version then
    raise exception 'version_conflict';
  end if;

  -- Validate everything before touching rows, so a bad payload never wipes the pool.
  for clean_symbol in select upper(btrim(value)) from jsonb_array_elements_text(incoming)
  loop
    if clean_symbol !~ '^[A-Z0-9.^=-]{1,12}$' then
      raise exception 'invalid_symbol';
    end if;
  end loop;

  delete from public.research_pool_items i where i.pool_id = target_pool;

  for clean_symbol in select upper(btrim(value)) from jsonb_array_elements_text(incoming)
  loop
    if clean_symbol = any(seen_symbols) then
      continue;
    end if;
    seen_symbols := seen_symbols || clean_symbol;

    insert into public.research_pool_items (
      pool_id,
      workspace_id,
      symbol,
      sort_order,
      added_by
    )
    values (target_pool, ws_id, clean_symbol, sort_index, uid);

    sort_index := sort_index + 1;
  end loop;

  update public.research_pools p
  set version = p.version + 1
  where p.id = target_pool;

  return public.research_pool_payload(target_pool);
end;
$$;

comment on function public.research_pool_payload(uuid) is
  'Phase 1c: uniform JSON payload for one research pool.';
comment on function public.get_my_research_pool() is
  'Phase 1c: read the default research pool of the personal workspace.';
comment on function public.replace_my_research_pool(jsonb, integer) is
  'Phase 1c: atomically replace the research pool symbols with an optional version check.';

revoke all on function public.research_pool_payload(uuid) from public, anon;
revoke all on function public.get_my_research_pool() from public, anon;
revoke all on function public.replace_my_research_pool(jsonb, integer) from public, anon;
grant execute on function public.research_pool_payload(uuid) to authenticated;
grant execute on function public.get_my_research_pool() to authenticated;
grant execute on function public.replace_my_research_pool(jsonb, integer) to authenticated;

notify pgrst, 'reload schema';
