-- Phase 1c: sync per-user UI settings (chart range / interval / indicators / chart mode).
--
-- The table already exists from Phase 0 (public.user_settings: user_id PK, version,
-- data jsonb, RLS "own row"), so this migration only adds the RPCs used by the
-- Worker. Everything is SECURITY INVOKER: the API calls these with the user's JWT,
-- so RLS still decides which row can be touched.
--
-- Merge semantics: the client sends { "<section>": { "updatedAt": <epoch ms>, "value": ... } }
-- patches and the server merges them one level deep into `data`. Conflicting
-- devices are resolved by `updatedAt` on the client; the server only guards
-- against lost updates through `version`.

create or replace function public.settings_payload(p_data jsonb, p_version integer)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select jsonb_build_object(
    'version', p_version,
    'data', coalesce(p_data, '{}'::jsonb)
  );
$$;

create or replace function public.get_my_settings()
returns jsonb
language plpgsql
security invoker
stable
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  row_data jsonb;
  row_version integer;
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;

  select s.data, s.version into row_data, row_version
  from public.user_settings s
  where s.user_id = uid;

  if not found then
    -- handle_new_user() creates this row, but accounts created before that
    -- trigger (or rows deleted by hand) must still work.
    insert into public.user_settings (user_id) values (uid)
    on conflict (user_id) do nothing;

    select s.data, s.version into row_data, row_version
    from public.user_settings s
    where s.user_id = uid;
  end if;

  return public.settings_payload(row_data, row_version);
end;
$$;

create or replace function public.patch_my_settings(
  p_sections jsonb,
  p_expected_version integer
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  row_data jsonb;
  row_version integer;
begin
  if uid is null then
    raise exception 'not_authenticated';
  end if;

  if p_sections is null or jsonb_typeof(p_sections) <> 'object' then
    raise exception 'invalid_sections';
  end if;

  -- UI settings are tiny; refuse anything that looks like a file upload.
  if octet_length(p_sections::text) > 16384 then
    raise exception 'settings_too_large';
  end if;

  select s.data, s.version into row_data, row_version
  from public.user_settings s
  where s.user_id = uid
  for update;

  if not found then
    insert into public.user_settings (user_id) values (uid)
    on conflict (user_id) do nothing;

    select s.data, s.version into row_data, row_version
    from public.user_settings s
    where s.user_id = uid
    for update;
  end if;

  if p_expected_version is not null and p_expected_version <> row_version then
    raise exception 'version_conflict';
  end if;

  update public.user_settings
  set data = coalesce(data, '{}'::jsonb) || p_sections,
      version = version + 1,
      updated_at = now()
  where user_id = uid
  returning data, version into row_data, row_version;

  return public.settings_payload(row_data, row_version);
end;
$$;

comment on function public.get_my_settings() is
  'Phase 1c: read the signed-in user settings document.';
comment on function public.patch_my_settings(jsonb, integer) is
  'Phase 1c: merge one level of settings sections with an optional version check.';
comment on function public.settings_payload(jsonb, integer) is
  'Phase 1c: uniform { version, data } payload for user settings.';
