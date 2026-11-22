-- Phase 1b: atomically read/replace the default watchlist for the signed-in user.
-- All functions are SECURITY INVOKER so RLS still checks workspace membership;
-- the API calls them with the user's JWT (never the service key).

create or replace function public.watchlist_payload(p_list_id uuid)
returns jsonb
language sql
security invoker
stable
set search_path = public
as $$
  select jsonb_build_object(
    'workspaceId', wl.workspace_id,
    'watchlist', jsonb_build_object(
      'id', wl.id,
      'name', wl.name,
      'version', wl.version,
      'items', coalesce(
        (
          select jsonb_agg(
            jsonb_build_object(
              'symbol', i.symbol,
              'groupId', i.group_id,
              'sortOrder', i.sort_order
            )
            order by i.sort_order, i.added_at
          )
          from public.watchlist_items i
          where i.watchlist_id = wl.id
        ),
        '[]'::jsonb
      ),
      'groups', coalesce(
        (
          select jsonb_agg(
            jsonb_build_object(
              'id', g.id,
              'name', g.name,
              'sortOrder', g.sort_order
            )
            order by g.sort_order, g.created_at
          )
          from public.watchlist_groups g
          where g.watchlist_id = wl.id
        ),
        '[]'::jsonb
      )
    )
  )
  from public.watchlists wl
  where wl.id = p_list_id;
$$;

create or replace function public.get_my_watchlist()
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  ws_id uuid;
  list_id uuid;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  select w.id into ws_id
  from public.workspaces w
  where w.owner_id = uid and w.deleted_at is null
  order by w.created_at
  limit 1;

  if ws_id is null then
    select m.workspace_id into ws_id
    from public.workspace_members m
    where m.user_id = uid
    order by m.joined_at
    limit 1;
  end if;

  if ws_id is null then
    ws_id := public.create_workspace('Personal');
  end if;

  select wl.id into list_id
  from public.watchlists wl
  where wl.workspace_id = ws_id and wl.is_default
  limit 1;

  if list_id is null then
    select wl.id into list_id
    from public.watchlists wl
    where wl.workspace_id = ws_id
    order by wl.sort_order, wl.created_at
    limit 1;
  end if;

  if list_id is null then
    insert into public.watchlists (workspace_id, name, is_default, created_by)
    values (ws_id, 'My Watchlist', true, uid)
    returning id into list_id;
  end if;

  return public.watchlist_payload(list_id);
end;
$$;

create or replace function public.replace_my_watchlist(
  p_list_id uuid,
  p_expected_version integer,
  p_groups jsonb,
  p_items jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  ws_id uuid;
  current_version integer;
  gid uuid;
  rec jsonb;
  group_key text;
  group_map jsonb := '{}'::jsonb;
  item_count integer := 0;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  if p_groups is null or jsonb_typeof(p_groups) <> 'array'
     or p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'invalid_payload';
  end if;

  select wl.workspace_id, wl.version into ws_id, current_version
  from public.watchlists wl
  where wl.id = p_list_id
  for update;

  if ws_id is null then
    raise exception 'watchlist_not_found';
  end if;

  if p_expected_version is distinct from current_version then
    raise exception 'version_conflict';
  end if;

  if jsonb_array_length(p_groups) > 12 then
    raise exception 'too_many_groups';
  end if;

  if jsonb_array_length(p_items) > 50 then
    raise exception 'too_many_items';
  end if;

  delete from public.watchlist_items where watchlist_id = p_list_id;
  delete from public.watchlist_groups where watchlist_id = p_list_id;

  for rec in select value from jsonb_array_elements(p_groups)
  loop
    group_key := nullif(rec->>'id', '');
    if group_key is null then
      raise exception 'invalid_group';
    end if;
    if char_length(btrim(coalesce(rec->>'name', ''))) not between 1 and 12 then
      raise exception 'invalid_group_name';
    end if;

    if group_key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      gid := group_key::uuid;
    else
      gid := gen_random_uuid();
    end if;

    insert into public.watchlist_groups (id, watchlist_id, workspace_id, name, sort_order)
    values (
      gid,
      p_list_id,
      ws_id,
      btrim(rec->>'name'),
      coalesce((rec->>'sortOrder')::integer, 0)
    );

    group_map := group_map || jsonb_build_object(group_key, gid);
  end loop;

  for rec in select value from jsonb_array_elements(p_items)
  loop
    if upper(coalesce(rec->>'symbol', '')) !~ '^[A-Z0-9.^=-]{1,12}$' then
      raise exception 'invalid_symbol';
    end if;

    gid := null;
    group_key := nullif(rec->>'groupId', '');
    if group_key is not null and group_map ? group_key then
      gid := (group_map->>group_key)::uuid;
    end if;

    insert into public.watchlist_items (
      watchlist_id,
      workspace_id,
      symbol,
      group_id,
      sort_order,
      added_by
    )
    values (
      p_list_id,
      ws_id,
      upper(rec->>'symbol'),
      gid,
      coalesce((rec->>'sortOrder')::integer, item_count),
      uid
    );

    item_count := item_count + 1;
  end loop;

  update public.watchlists
  set version = version + 1
  where id = p_list_id;

  return public.watchlist_payload(p_list_id);
end;
$$;

revoke all on function public.watchlist_payload(uuid) from public, anon;
revoke all on function public.get_my_watchlist() from public, anon;
revoke all on function public.replace_my_watchlist(uuid, integer, jsonb, jsonb) from public, anon;
grant execute on function public.watchlist_payload(uuid) to authenticated;
grant execute on function public.get_my_watchlist() to authenticated;
grant execute on function public.replace_my_watchlist(uuid, integer, jsonb, jsonb) to authenticated;

notify pgrst, 'reload schema';
