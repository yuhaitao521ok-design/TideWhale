-- Phase 1c: multiple watchlists per workspace (list-level metadata + CRUD).
--
-- Phase 1b already syncs items/groups for one list
-- (`watchlist_payload` / `replace_my_watchlist`). This migration only adds the
-- list layer so the UI can offer a switcher. All functions are SECURITY INVOKER:
-- RLS still decides which lists a user may see or edit, and every statement
-- additionally filters by the caller's personal workspace.

create or replace function public.watchlist_summaries(p_ws uuid)
returns jsonb
language sql
security invoker
stable
set search_path = public
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', wl.id,
        'name', wl.name,
        'isDefault', wl.is_default,
        'version', wl.version,
        'itemCount', (
          select count(*)::integer
          from public.watchlist_items i
          where i.watchlist_id = wl.id
        ),
        'groupCount', (
          select count(*)::integer
          from public.watchlist_groups g
          where g.watchlist_id = wl.id
        )
      )
      order by wl.is_default desc, wl.sort_order, wl.created_at
    ),
    '[]'::jsonb
  )
  from public.watchlists wl
  where wl.workspace_id = p_ws;
$$;

create or replace function public.watchlists_payload(p_ws uuid)
returns jsonb
language sql
security invoker
stable
set search_path = public
as $$
  select jsonb_build_object(
    'workspaceId', p_ws,
    'lists', public.watchlist_summaries(p_ws)
  );
$$;

create or replace function public.get_my_watchlists()
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  ws_id uuid := public.my_workspace_id();
begin
  return public.watchlists_payload(ws_id);
end;
$$;

create or replace function public.create_my_watchlist(p_name text)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  ws_id uuid := public.my_workspace_id();
  clean_name text := btrim(coalesce(p_name, ''));
  list_count integer;
  next_sort integer;
  new_id uuid;
begin
  -- Must match MAX_WATCHLIST_NAME in lib/watchlist-cloud.ts.
  if char_length(clean_name) not between 1 and 20 then
    raise exception 'invalid_watchlist_name';
  end if;

  -- Must match MAX_WATCHLISTS in lib/watchlist-cloud.ts.
  select count(*) into list_count
  from public.watchlists wl
  where wl.workspace_id = ws_id;

  if list_count >= 6 then
    raise exception 'too_many_watchlists';
  end if;

  select coalesce(max(wl.sort_order) + 1, 0) into next_sort
  from public.watchlists wl
  where wl.workspace_id = ws_id;

  insert into public.watchlists (workspace_id, name, is_default, sort_order, created_by)
  values (ws_id, clean_name, false, next_sort, uid)
  returning id into new_id;

  return jsonb_build_object(
    'workspaceId', ws_id,
    'id', new_id,
    'lists', public.watchlist_summaries(ws_id)
  );
end;
$$;

create or replace function public.rename_my_watchlist(p_list_id uuid, p_name text)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  ws_id uuid := public.my_workspace_id();
  clean_name text := btrim(coalesce(p_name, ''));
  affected integer;
begin
  if char_length(clean_name) not between 1 and 20 then
    raise exception 'invalid_watchlist_name';
  end if;

  update public.watchlists wl
  set name = clean_name
  where wl.id = p_list_id and wl.workspace_id = ws_id;

  get diagnostics affected = row_count;
  if affected = 0 then
    raise exception 'watchlist_not_found';
  end if;

  return public.watchlists_payload(ws_id);
end;
$$;

create or replace function public.delete_my_watchlist(p_list_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  ws_id uuid := public.my_workspace_id();
  was_default boolean;
  list_count integer;
begin
  select wl.is_default into was_default
  from public.watchlists wl
  where wl.id = p_list_id and wl.workspace_id = ws_id;

  if not found then
    raise exception 'watchlist_not_found';
  end if;

  select count(*) into list_count
  from public.watchlists wl
  where wl.workspace_id = ws_id;

  if list_count <= 1 then
    raise exception 'cannot_delete_last_list';
  end if;

  delete from public.watchlists wl
  where wl.id = p_list_id and wl.workspace_id = ws_id;

  -- Promote the oldest remaining list so the workspace always has a default.
  if was_default then
    update public.watchlists wl
    set is_default = true
    where wl.id = (
      select wl2.id
      from public.watchlists wl2
      where wl2.workspace_id = ws_id
      order by wl2.sort_order, wl2.created_at
      limit 1
    );
  end if;

  return public.watchlists_payload(ws_id);
end;
$$;

comment on function public.watchlist_summaries(uuid) is
  'Phase 1c: list metadata (name, default flag, version, counts) for one workspace.';
comment on function public.watchlists_payload(uuid) is
  'Phase 1c: workspaceId + list summaries payload.';
comment on function public.get_my_watchlists() is
  'Phase 1c: list the personal workspace watchlists.';
comment on function public.create_my_watchlist(text) is
  'Phase 1c: create a watchlist (<= 6 per workspace, name 1-20 chars).';
comment on function public.rename_my_watchlist(uuid, text) is
  'Phase 1c: rename a watchlist owned by the personal workspace.';
comment on function public.delete_my_watchlist(uuid) is
  'Phase 1c: delete a watchlist (never the last one) and keep a default.';

revoke all on function public.watchlist_summaries(uuid) from public, anon;
revoke all on function public.watchlists_payload(uuid) from public, anon;
revoke all on function public.get_my_watchlists() from public, anon;
revoke all on function public.create_my_watchlist(text) from public, anon;
revoke all on function public.rename_my_watchlist(uuid, text) from public, anon;
revoke all on function public.delete_my_watchlist(uuid) from public, anon;
grant execute on function public.watchlist_summaries(uuid) to authenticated;
grant execute on function public.watchlists_payload(uuid) to authenticated;
grant execute on function public.get_my_watchlists() to authenticated;
grant execute on function public.create_my_watchlist(text) to authenticated;
grant execute on function public.rename_my_watchlist(uuid, text) to authenticated;
grant execute on function public.delete_my_watchlist(uuid) to authenticated;

notify pgrst, 'reload schema';
