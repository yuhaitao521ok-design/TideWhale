-- Phase 1c: sync the backtest library and comparison snapshots per account.
--
-- Both tables exist since Phase 0:
--   * public.backtest_library  (workspace_id PK, version, data jsonb) - the v2
--     `{ symbols, groups, assignment, weights }` document shipped from localStorage.
--   * public.backtest_snapshots(id, workspace_id, user_id, name, result jsonb).
-- All functions are SECURITY INVOKER so RLS still decides what can be touched.

create or replace function public.my_workspace_id()
returns uuid
language plpgsql
security invoker
stable
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  ws_id uuid;
begin
  if uid is null then
    raise exception 'not_authenticated';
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
    raise exception 'workspace_not_found';
  end if;

  return ws_id;
end;
$$;

create or replace function public.get_my_backtest_library()
returns jsonb
language plpgsql
security invoker
stable
set search_path = public
as $$
declare
  ws_id uuid := public.my_workspace_id();
  row_data jsonb;
  row_version integer;
begin
  select l.data, l.version into row_data, row_version
  from public.backtest_library l
  where l.workspace_id = ws_id;

  if not found then
    insert into public.backtest_library (workspace_id) values (ws_id)
    on conflict (workspace_id) do nothing;

    select l.data, l.version into row_data, row_version
    from public.backtest_library l
    where l.workspace_id = ws_id;
  end if;

  return jsonb_build_object(
    'version', row_version,
    'data', coalesce(row_data, '{}'::jsonb)
  );
end;
$$;

create or replace function public.replace_my_backtest_library(
  p_data jsonb,
  p_expected_version integer
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  ws_id uuid := public.my_workspace_id();
  incoming jsonb := coalesce(p_data, '{}'::jsonb);
  row_version integer;
begin
  if jsonb_typeof(incoming) <> 'object' then
    raise exception 'invalid_library';
  end if;

  if octet_length(incoming::text) > 32768 then
    raise exception 'library_too_large';
  end if;

  select l.version into row_version
  from public.backtest_library l
  where l.workspace_id = ws_id
  for update;

  if not found then
    insert into public.backtest_library (workspace_id) values (ws_id)
    on conflict (workspace_id) do nothing;

    select l.version into row_version
    from public.backtest_library l
    where l.workspace_id = ws_id
    for update;
  end if;

  if p_expected_version is not null and p_expected_version <> row_version then
    raise exception 'version_conflict';
  end if;

  update public.backtest_library
  set data = incoming,
      version = version + 1,
      updated_at = now()
  where workspace_id = ws_id;

  return public.get_my_backtest_library();
end;
$$;

comment on function public.my_workspace_id() is
  'Phase 1c: current personal workspace (owned first, membership fallback).';
comment on function public.get_my_backtest_library() is
  'Phase 1c: read the personal workspace backtest library.';
comment on function public.replace_my_backtest_library(jsonb, integer) is
  'Phase 1c: replace the backtest library with an optional version check.';

create or replace function public.get_my_backtest_snapshots()
returns jsonb
language plpgsql
security invoker
stable
set search_path = public
as $$
declare
  ws_id uuid := public.my_workspace_id();
  uid uuid := auth.uid();
begin
  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'id', s.id,
          'label', s.name,
          'result', s.result,
          'createdAt', s.created_at
        )
        order by s.created_at desc
      )
      from public.backtest_snapshots s
      where s.workspace_id = ws_id
        and s.user_id = uid
    ),
    '[]'::jsonb
  );
end;
$$;

create or replace function public.replace_my_backtest_snapshots(p_snapshots jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  ws_id uuid := public.my_workspace_id();
  uid uuid := auth.uid();
  incoming jsonb := coalesce(p_snapshots, '[]'::jsonb);
begin
  if jsonb_typeof(incoming) <> 'array' then
    raise exception 'invalid_snapshots';
  end if;

  -- Must match MAX_SNAPSHOTS in lib/backtest-snapshot.ts.
  if jsonb_array_length(incoming) > 6 then
    raise exception 'too_many_snapshots';
  end if;

  if octet_length(incoming::text) > 524288 then
    raise exception 'snapshots_too_large';
  end if;

  delete from public.backtest_snapshots s
  where s.workspace_id = ws_id
    and s.user_id = uid
    and s.id not in (
      select (item->>'id')::uuid
      from jsonb_array_elements(incoming) as item
    );

  insert into public.backtest_snapshots (
    id,
    workspace_id,
    user_id,
    name,
    result,
    created_at
  )
  select
    (item->>'id')::uuid,
    ws_id,
    uid,
    left(coalesce(nullif(btrim(item->>'label'), ''), 'Snapshot'), 60),
    coalesce(item->'result', '{}'::jsonb),
    coalesce(nullif(item->>'createdAt', '')::timestamptz, now())
  from jsonb_array_elements(incoming) as item
  on conflict (id) do update
    set name = excluded.name,
        result = excluded.result,
        created_at = excluded.created_at
    -- Never overwrite another account's snapshot.
    where public.backtest_snapshots.user_id = uid;

  return public.get_my_backtest_snapshots();
end;
$$;

comment on function public.get_my_backtest_snapshots() is
  'Phase 1c: list the signed-in user comparison snapshots.';
comment on function public.replace_my_backtest_snapshots(jsonb) is
  'Phase 1c: atomically replace the signed-in user snapshots (<= 6).';

