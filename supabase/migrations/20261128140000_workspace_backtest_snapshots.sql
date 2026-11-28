-- Phase 3: workspace-scoped backtest comparison snapshots.
--
-- `20261128130000` covered the library; snapshots are the last piece of the
-- backtest data model still pinned to the personal workspace. Snapshots remain
-- per user inside a workspace (`user_id`), so team members do not see each
-- other's comparisons — only the workspace scoping changes.

create or replace function public.get_workspace_backtest_snapshots(p_ws uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if not public.is_ws_member(p_ws) then
    raise exception 'workspace_not_found';
  end if;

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
      where s.workspace_id = p_ws
        and s.user_id = uid
    ),
    '[]'::jsonb
  );
end;
$$;

create or replace function public.replace_workspace_backtest_snapshots(
  p_ws uuid,
  p_snapshots jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  incoming jsonb := coalesce(p_snapshots, '[]'::jsonb);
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
  where s.workspace_id = p_ws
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
    p_ws,
    uid,
    left(coalesce(nullif(btrim(item->>'label'), ''), 'Snapshot'), 60),
    coalesce(item->'result', '{}'::jsonb),
    coalesce(nullif(item->>'createdAt', '')::timestamptz, now())
  from jsonb_array_elements(incoming) as item
  on conflict (id) do update
    set name = excluded.name,
        result = excluded.result,
        created_at = excluded.created_at
    -- Never overwrite another account's (or another workspace's) snapshot.
    where public.backtest_snapshots.user_id = uid
      and public.backtest_snapshots.workspace_id = p_ws;

  return public.get_workspace_backtest_snapshots(p_ws);
end;
$$;

comment on function public.get_workspace_backtest_snapshots(uuid) is
  'Phase 3: my comparison snapshots inside an explicit workspace.';
comment on function public.replace_workspace_backtest_snapshots(uuid, jsonb) is
  'Phase 3: atomically replace my snapshots inside an explicit workspace (<= 6).';

revoke all on function public.get_workspace_backtest_snapshots(uuid) from public, anon;
revoke all on function public.replace_workspace_backtest_snapshots(uuid, jsonb) from public, anon;
grant execute on function public.get_workspace_backtest_snapshots(uuid) to authenticated;
grant execute on function public.replace_workspace_backtest_snapshots(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
