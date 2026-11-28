-- Phase 3: workspace-scoped research pool + backtest library.
--
-- Mirrors 20261128120000_workspace_watchlists.sql: the Phase 1c RPCs always
-- resolved the caller's personal workspace, so team members could not read or
-- edit the shared pool / library. These variants take the workspace explicitly.
--
-- SECURITY INVOKER + RLS throughout; `is_ws_member` / `can_edit_ws` only turn
-- silent empty results into errors the API can map to 403 / 404.

create or replace function public.get_workspace_research_pool(p_ws uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  target_pool uuid;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if not public.is_ws_member(p_ws) then
    raise exception 'workspace_not_found';
  end if;

  select p.id into target_pool
  from public.research_pools p
  where p.workspace_id = p_ws and p.is_default
  limit 1;

  if target_pool is null then
    select p.id into target_pool
    from public.research_pools p
    where p.workspace_id = p_ws
    order by p.sort_order, p.created_at
    limit 1;
  end if;

  if target_pool is null then
    -- Viewers cannot create one; they simply see an empty pool.
    if not public.can_edit_ws(p_ws) then
      return null;
    end if;

    insert into public.research_pools (workspace_id, name, is_default, created_by)
    values (p_ws, 'My Research', true, uid)
    returning id into target_pool;
  end if;

  return public.research_pool_payload(target_pool);
end;
$$;

create or replace function public.replace_workspace_research_pool(
  p_ws uuid,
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
  incoming jsonb := coalesce(p_symbols, '[]'::jsonb);
  target_pool uuid;
  row_version integer;
  clean_symbol text;
  seen_symbols text[] := array[]::text[];
  sort_index integer := 0;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if not public.is_ws_member(p_ws) then
    raise exception 'workspace_not_found';
  end if;
  if not public.can_edit_ws(p_ws) then
    raise exception 'forbidden';
  end if;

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
  where p.workspace_id = p_ws and p.is_default
  for update;

  if target_pool is null then
    insert into public.research_pools (workspace_id, name, is_default, created_by)
    values (p_ws, 'My Research', true, uid)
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
    values (target_pool, p_ws, clean_symbol, sort_index, uid);

    sort_index := sort_index + 1;
  end loop;

  update public.research_pools p
  set version = p.version + 1
  where p.id = target_pool;

  return public.research_pool_payload(target_pool);
end;
$$;
create or replace function public.get_workspace_backtest_library(p_ws uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  row_data jsonb;
  row_version integer;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if not public.is_ws_member(p_ws) then
    raise exception 'workspace_not_found';
  end if;

  select l.data, l.version into row_data, row_version
  from public.backtest_library l
  where l.workspace_id = p_ws;

  if not found then
    -- Row is created on first save; viewers get an empty library instead.
    if not public.can_edit_ws(p_ws) then
      return jsonb_build_object('version', 0, 'data', '{}'::jsonb);
    end if;

    insert into public.backtest_library (workspace_id) values (p_ws)
    on conflict (workspace_id) do nothing;

    select l.data, l.version into row_data, row_version
    from public.backtest_library l
    where l.workspace_id = p_ws;
  end if;

  return jsonb_build_object(
    'version', coalesce(row_version, 0),
    'data', coalesce(row_data, '{}'::jsonb)
  );
end;
$$;

create or replace function public.replace_workspace_backtest_library(
  p_ws uuid,
  p_data jsonb,
  p_expected_version integer
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  incoming jsonb := coalesce(p_data, '{}'::jsonb);
  row_version integer;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if not public.is_ws_member(p_ws) then
    raise exception 'workspace_not_found';
  end if;
  if not public.can_edit_ws(p_ws) then
    raise exception 'forbidden';
  end if;

  if jsonb_typeof(incoming) <> 'object' then
    raise exception 'invalid_library';
  end if;

  if octet_length(incoming::text) > 32768 then
    raise exception 'library_too_large';
  end if;

  select l.version into row_version
  from public.backtest_library l
  where l.workspace_id = p_ws
  for update;

  if not found then
    insert into public.backtest_library (workspace_id) values (p_ws)
    on conflict (workspace_id) do nothing;

    select l.version into row_version
    from public.backtest_library l
    where l.workspace_id = p_ws
    for update;
  end if;

  if p_expected_version is not null and p_expected_version <> row_version then
    raise exception 'version_conflict';
  end if;

  update public.backtest_library
  set data = incoming,
      version = version + 1,
      updated_at = now()
  where workspace_id = p_ws;

  return public.get_workspace_backtest_library(p_ws);
end;
$$;

comment on function public.get_workspace_research_pool(uuid) is
  'Phase 3: default research pool of an explicit workspace.';
comment on function public.replace_workspace_research_pool(uuid, jsonb, integer) is
  'Phase 3: replace the research pool symbols of an explicit workspace.';
comment on function public.get_workspace_backtest_library(uuid) is
  'Phase 3: backtest library of an explicit workspace.';
comment on function public.replace_workspace_backtest_library(uuid, jsonb, integer) is
  'Phase 3: replace the backtest library of an explicit workspace.';

revoke all on function public.get_workspace_research_pool(uuid) from public, anon;
revoke all on function public.replace_workspace_research_pool(uuid, jsonb, integer) from public, anon;
revoke all on function public.get_workspace_backtest_library(uuid) from public, anon;
revoke all on function public.replace_workspace_backtest_library(uuid, jsonb, integer) from public, anon;
grant execute on function public.get_workspace_research_pool(uuid) to authenticated;
grant execute on function public.replace_workspace_research_pool(uuid, jsonb, integer) to authenticated;
grant execute on function public.get_workspace_backtest_library(uuid) to authenticated;
grant execute on function public.replace_workspace_backtest_library(uuid, jsonb, integer) to authenticated;

notify pgrst, 'reload schema';

