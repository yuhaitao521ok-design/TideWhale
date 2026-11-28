-- Phase 3: workspace-scoped watchlists.
--
-- Phase 1b/1c RPCs always resolved the caller's *personal* workspace
-- (`my_workspace_id()`). Team members need to read and edit the lists of any
-- workspace they belong to, so these variants take the workspace explicitly.
--
-- All functions are SECURITY INVOKER: RLS still decides visibility, and the
-- `is_ws_member` / `can_edit_ws` checks below only turn silent empty results
-- into explicit errors the API can map to 403 / 404.

create or replace function public.get_workspace_watchlist(p_ws uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  list_id uuid;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if not public.is_ws_member(p_ws) then
    raise exception 'workspace_not_found';
  end if;

  select wl.id into list_id
  from public.watchlists wl
  where wl.workspace_id = p_ws and wl.is_default
  limit 1;

  if list_id is null then
    select wl.id into list_id
    from public.watchlists wl
    where wl.workspace_id = p_ws
    order by wl.sort_order, wl.created_at
    limit 1;
  end if;

  if list_id is null then
    -- A fresh team workspace may not have lists yet; editors get one created,
    -- viewers simply see an empty payload instead of an error.
    if not public.can_edit_ws(p_ws) then
      return jsonb_build_object('workspaceId', p_ws, 'watchlist', null);
    end if;

    insert into public.watchlists (workspace_id, name, is_default, created_by)
    values (p_ws, 'My Watchlist', true, uid)
    returning id into list_id;
  end if;

  return public.watchlist_payload(list_id);
end;
$$;

create or replace function public.get_workspace_watchlists(p_ws uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if not public.is_ws_member(p_ws) then
    raise exception 'workspace_not_found';
  end if;

  return public.watchlists_payload(p_ws);
end;
$$;
create or replace function public.create_workspace_watchlist(p_ws uuid, p_name text)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  clean_name text := btrim(coalesce(p_name, ''));
  list_count integer;
  next_sort integer;
  new_id uuid;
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

  -- Must match MAX_WATCHLIST_NAME in lib/watchlist-cloud.ts.
  if char_length(clean_name) not between 1 and 20 then
    raise exception 'invalid_watchlist_name';
  end if;

  -- Must match MAX_WATCHLISTS in lib/watchlist-cloud.ts.
  select count(*) into list_count
  from public.watchlists wl
  where wl.workspace_id = p_ws;

  if list_count >= 6 then
    raise exception 'too_many_watchlists';
  end if;

  select coalesce(max(wl.sort_order) + 1, 0) into next_sort
  from public.watchlists wl
  where wl.workspace_id = p_ws;

  insert into public.watchlists (workspace_id, name, is_default, sort_order, created_by)
  values (p_ws, clean_name, false, next_sort, uid)
  returning id into new_id;

  return jsonb_build_object(
    'workspaceId', p_ws,
    'id', new_id,
    'lists', public.watchlist_summaries(p_ws)
  );
end;
$$;

create or replace function public.rename_workspace_watchlist(
  p_ws uuid,
  p_list_id uuid,
  p_name text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  clean_name text := btrim(coalesce(p_name, ''));
  affected integer;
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

  if char_length(clean_name) not between 1 and 20 then
    raise exception 'invalid_watchlist_name';
  end if;

  update public.watchlists wl
  set name = clean_name
  where wl.id = p_list_id and wl.workspace_id = p_ws;

  get diagnostics affected = row_count;
  if affected = 0 then
    raise exception 'watchlist_not_found';
  end if;

  return public.watchlists_payload(p_ws);
end;
$$;

create or replace function public.delete_workspace_watchlist(p_ws uuid, p_list_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  was_default boolean;
  list_count integer;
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

  select wl.is_default into was_default
  from public.watchlists wl
  where wl.id = p_list_id and wl.workspace_id = p_ws;

  if not found then
    raise exception 'watchlist_not_found';
  end if;

  select count(*) into list_count
  from public.watchlists wl
  where wl.workspace_id = p_ws;

  if list_count <= 1 then
    raise exception 'cannot_delete_last_list';
  end if;

  delete from public.watchlists wl
  where wl.id = p_list_id and wl.workspace_id = p_ws;

  -- Promote the oldest remaining list so the workspace always has a default.
  if was_default then
    update public.watchlists wl
    set is_default = true
    where wl.id = (
      select wl2.id
      from public.watchlists wl2
      where wl2.workspace_id = p_ws
      order by wl2.sort_order, wl2.created_at
      limit 1
    );
  end if;

  return public.watchlists_payload(p_ws);
end;
$$;

comment on function public.get_workspace_watchlist(uuid) is
  'Phase 3: default (or first) watchlist payload for an explicit workspace.';
comment on function public.get_workspace_watchlists(uuid) is
  'Phase 3: list summaries for an explicit workspace.';
comment on function public.create_workspace_watchlist(uuid, text) is
  'Phase 3: create a watchlist in a workspace I can edit (<= 6, name 1-20).';
comment on function public.rename_workspace_watchlist(uuid, uuid, text) is
  'Phase 3: rename a watchlist inside an explicit workspace.';
comment on function public.delete_workspace_watchlist(uuid, uuid) is
  'Phase 3: delete a watchlist (never the last one) and keep a default.';

revoke all on function public.get_workspace_watchlist(uuid) from public, anon;
revoke all on function public.get_workspace_watchlists(uuid) from public, anon;
revoke all on function public.create_workspace_watchlist(uuid, text) from public, anon;
revoke all on function public.rename_workspace_watchlist(uuid, uuid, text) from public, anon;
revoke all on function public.delete_workspace_watchlist(uuid, uuid) from public, anon;
grant execute on function public.get_workspace_watchlist(uuid) to authenticated;
grant execute on function public.get_workspace_watchlists(uuid) to authenticated;
grant execute on function public.create_workspace_watchlist(uuid, text) to authenticated;
grant execute on function public.rename_workspace_watchlist(uuid, uuid, text) to authenticated;
grant execute on function public.delete_workspace_watchlist(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';

