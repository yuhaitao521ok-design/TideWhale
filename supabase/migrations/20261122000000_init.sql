-- TideWhale Phase 0: user, workspace and persistence schema.
--
-- Apply with:
--   supabase link --project-ref <ref>
--   supabase db push
--
-- Design notes:
--   * Market data (quotes / candles / news / 13F) is intentionally NOT stored here.
--   * User-owned resources hang off `workspace_id`; every user gets a personal
--     workspace from the auth.users trigger, so the UI can stay "personal" while
--     teams are supported without a later migration.
--   * RLS is the second line of defence; the Worker also filters by session user.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists citext with schema extensions;

-- ---------------------------------------------------------------------------
-- Identity
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email extensions.citext not null,
  display_name text,
  avatar_url text,
  locale text not null default 'en',
  timezone text not null default 'Asia/Singapore',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists profiles_email_key on public.profiles (email);

-- ---------------------------------------------------------------------------
-- Workspaces (personal workspace is created by the auth trigger)
-- ---------------------------------------------------------------------------

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  slug text unique,
  owner_id uuid not null references public.profiles (id) on delete restrict,
  plan text not null default 'free',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member'
    check (role in ('owner', 'admin', 'member', 'viewer')),
  joined_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table if not exists public.workspace_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email extensions.citext not null,
  role text not null default 'member'
    check (role in ('owner', 'admin', 'member', 'viewer')),
  token_hash text not null unique,
  invited_by uuid references public.profiles (id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists workspace_invites_pending_email
  on public.workspace_invites (workspace_id, email)
  where accepted_at is null;

-- Per-user preferences (theme, locale, chart settings, indicator config...).
-- UI prefs change often, so they live in JSONB instead of one column per toggle.
create table if not exists public.user_settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  version integer not null default 1,
  data jsonb not null default '{}'::jsonb
    check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Watchlists (workspace-scoped, multiple lists per workspace)
-- ---------------------------------------------------------------------------

create table if not exists public.watchlists (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  is_default boolean not null default false,
  sort_order integer not null default 0,
  version integer not null default 1,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id)
);

create unique index if not exists watchlists_one_default
  on public.watchlists (workspace_id) where is_default;
create unique index if not exists watchlists_name_key
  on public.watchlists (workspace_id, lower(name));

create table if not exists public.watchlist_groups (
  id uuid primary key default gen_random_uuid(),
  watchlist_id uuid not null,
  workspace_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 12),
  color text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (watchlist_id, workspace_id)
    references public.watchlists (id, workspace_id) on delete cascade
);

create unique index if not exists watchlist_groups_name_key
  on public.watchlist_groups (watchlist_id, lower(name));

create table if not exists public.watchlist_items (
  id uuid primary key default gen_random_uuid(),
  watchlist_id uuid not null,
  workspace_id uuid not null,
  symbol text not null check (symbol ~ '^[A-Z0-9.^=-]{1,12}$'),
  group_id uuid references public.watchlist_groups (id) on delete set null,
  sort_order integer not null default 0,
  note text,
  added_by uuid references public.profiles (id) on delete set null,
  added_at timestamptz not null default now(),
  unique (watchlist_id, symbol),
  foreign key (watchlist_id, workspace_id)
    references public.watchlists (id, workspace_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Price alerts (personal; workspace_id only gives context for team views)
-- ---------------------------------------------------------------------------

create table if not exists public.price_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  workspace_id uuid references public.workspaces (id) on delete cascade,
  symbol text not null check (symbol ~ '^[A-Z0-9.^=-]{1,12}$'),
  direction text not null check (direction in ('above', 'below')),
  target_price numeric(20, 6) not null check (target_price > 0),
  status text not null default 'active'
    check (status in ('active', 'triggered', 'paused')),
  last_checked_price numeric(20, 6),
  last_checked_at timestamptz,
  triggered_at timestamptz,
  triggered_price numeric(20, 6),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.alert_events (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references public.price_alerts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  price numeric(20, 6) not null,
  triggered_at timestamptz not null default now(),
  channels text[] not null default '{}',
  dedupe_key text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.notification_preferences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  email_enabled boolean not null default true,
  push_enabled boolean not null default false,
  quiet_hours_start time,
  quiet_hours_end time,
  timezone text not null default 'Asia/Singapore',
  updated_at timestamptz not null default now(),
  check (
    quiet_hours_start is null
    or quiet_hours_end is null
    or quiet_hours_start <> quiet_hours_end
  )
);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  unique (user_id, endpoint)
);

-- ---------------------------------------------------------------------------
-- Research pools (workspace-scoped)
-- ---------------------------------------------------------------------------

create table if not exists public.research_pools (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  is_default boolean not null default false,
  sort_order integer not null default 0,
  version integer not null default 1,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, workspace_id)
);

create unique index if not exists research_pools_one_default
  on public.research_pools (workspace_id) where is_default;
create unique index if not exists research_pools_name_key
  on public.research_pools (workspace_id, lower(name));

create table if not exists public.research_pool_items (
  id uuid primary key default gen_random_uuid(),
  pool_id uuid not null,
  workspace_id uuid not null,
  symbol text not null check (symbol ~ '^[A-Z0-9.^=-]{1,12}$'),
  sort_order integer not null default 0,
  added_by uuid references public.profiles (id) on delete set null,
  added_at timestamptz not null default now(),
  unique (pool_id, symbol),
  foreign key (pool_id, workspace_id)
    references public.research_pools (id, workspace_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Backtest presets / library / runs
-- ---------------------------------------------------------------------------

create table if not exists public.backtest_presets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  symbol text not null check (symbol ~ '^[A-Z0-9.^=-]{1,12}$'),
  strategies jsonb not null default '[]'::jsonb,
  params jsonb not null default '{}'::jsonb,
  range text not null default '1Y',
  interval text not null default '1d',
  initial_capital numeric(20, 2) not null default 10000 check (initial_capital > 0),
  version integer not null default 1,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists backtest_presets_name_key
  on public.backtest_presets (workspace_id, lower(name));

create table if not exists public.backtest_library (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  version integer not null default 1,
  data jsonb not null default '{}'::jsonb
    check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now()
);

create table if not exists public.backtest_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  preset_id uuid references public.backtest_presets (id) on delete set null,
  symbol text not null check (symbol ~ '^[A-Z0-9.^=-]{1,12}$'),
  params jsonb not null default '{}'::jsonb,
  summary jsonb not null default '{}'::jsonb,
  artifact_key text,
  created_at timestamptz not null default now()
);

create table if not exists public.backtest_snapshots (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Bookmarks / sharing / audit / jobs
-- ---------------------------------------------------------------------------

create table if not exists public.news_bookmarks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  workspace_id uuid references public.workspaces (id) on delete set null,
  url_hash text not null,
  url text not null,
  title text not null,
  source text,
  published_at timestamptz,
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, url_hash)
);

create table if not exists public.share_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  resource_type text not null
    check (resource_type in ('watchlist', 'research_pool', 'backtest', 'report')),
  resource_id uuid not null,
  token_hash text not null unique,
  created_by uuid references public.profiles (id) on delete set null,
  expires_at timestamptz,
  revoked_at timestamptz,
  view_count integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id bigint generated by default as identity primary key,
  workspace_id uuid references public.workspaces (id) on delete set null,
  user_id uuid references public.profiles (id) on delete set null,
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  ip inet,
  user_agent text,
  created_at timestamptz not null default now()
);

-- Written only by the scheduled jobs Worker (service role); no RLS policies.
create table if not exists public.job_runs (
  id uuid primary key default gen_random_uuid(),
  job text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text,
  detail jsonb not null default '{}'::jsonb
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index if not exists workspace_members_user_idx
  on public.workspace_members (user_id);
create index if not exists workspaces_owner_idx
  on public.workspaces (owner_id);
create index if not exists workspace_invites_workspace_idx
  on public.workspace_invites (workspace_id, created_at desc);

create index if not exists watchlists_workspace_idx
  on public.watchlists (workspace_id, sort_order);
create index if not exists watchlist_groups_watchlist_idx
  on public.watchlist_groups (watchlist_id, sort_order);
create index if not exists watchlist_items_watchlist_idx
  on public.watchlist_items (watchlist_id, sort_order);
create index if not exists watchlist_items_symbol_idx
  on public.watchlist_items (workspace_id, symbol);

create index if not exists price_alerts_user_status_idx
  on public.price_alerts (user_id, status);
create index if not exists price_alerts_active_symbol_idx
  on public.price_alerts (symbol) where status = 'active';
create index if not exists alert_events_alert_idx
  on public.alert_events (alert_id, triggered_at desc);
create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

create index if not exists research_pools_workspace_idx
  on public.research_pools (workspace_id, sort_order);
create index if not exists research_pool_items_pool_idx
  on public.research_pool_items (pool_id, sort_order);

create index if not exists backtest_presets_workspace_idx
  on public.backtest_presets (workspace_id, updated_at desc);
create index if not exists backtest_runs_workspace_idx
  on public.backtest_runs (workspace_id, created_at desc);
create index if not exists backtest_snapshots_workspace_idx
  on public.backtest_snapshots (workspace_id, created_at desc);

create index if not exists news_bookmarks_user_idx
  on public.news_bookmarks (user_id, created_at desc);
create index if not exists share_links_workspace_idx
  on public.share_links (workspace_id, created_at desc);
create index if not exists audit_logs_workspace_idx
  on public.audit_logs (workspace_id, created_at desc);
create index if not exists job_runs_job_idx
  on public.job_runs (job, started_at desc);

-- ---------------------------------------------------------------------------
-- Helper functions (security definer avoids recursive RLS lookups)
-- ---------------------------------------------------------------------------

create or replace function public.is_ws_member(ws uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = ws
      and m.user_id = auth.uid()
  );
$$;

create or replace function public.is_ws_admin(ws uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = ws
      and m.user_id = auth.uid()
      and m.role in ('owner', 'admin')
  );
$$;

create or replace function public.can_edit_ws(ws uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = ws
      and m.user_id = auth.uid()
      and m.role in ('owner', 'admin', 'member')
  );
$$;

create or replace function public.is_ws_owner(ws uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
    from public.workspaces w
    where w.id = ws
      and w.owner_id = auth.uid()
  );
$$;

-- Used by profiles RLS so members of the same workspace can resolve names.
create or replace function public.shares_workspace_with(target uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select target = auth.uid()
    or exists (
      select 1
      from public.workspace_members me
      join public.workspace_members them
        on them.workspace_id = me.workspace_id
      where me.user_id = auth.uid()
        and them.user_id = target
    );
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Signup bootstrap / workspace + invite RPCs
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  ws_id uuid;
  fallback_name text;
begin
  if new.email is null then
    raise exception 'email is required';
  end if;

  fallback_name := coalesce(
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(new.raw_user_meta_data ->> 'name', ''),
    split_part(new.email, '@', 1)
  );

  insert into public.profiles (id, email, display_name)
  values (new.id, new.email::extensions.citext, fallback_name)
  on conflict (id) do nothing;

  select w.id into ws_id
  from public.workspaces w
  where w.owner_id = new.id
    and w.deleted_at is null
  order by w.created_at
  limit 1;

  if ws_id is null then
    insert into public.workspaces (name, owner_id)
    values ('Personal', new.id)
    returning id into ws_id;
  end if;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (ws_id, new.id, 'owner')
  on conflict (workspace_id, user_id) do update set role = 'owner';

  insert into public.watchlists (workspace_id, name, is_default, created_by)
  select ws_id, 'My Watchlist', true, new.id
  where not exists (
    select 1 from public.watchlists
    where workspace_id = ws_id and is_default
  );

  insert into public.research_pools (workspace_id, name, is_default, created_by)
  select ws_id, 'My Research', true, new.id
  where not exists (
    select 1 from public.research_pools
    where workspace_id = ws_id and is_default
  );

  insert into public.user_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.notification_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.backtest_library (workspace_id)
  values (ws_id)
  on conflict (workspace_id) do nothing;

  return new;
end;
$$;

create or replace function public.create_workspace(workspace_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  ws_id uuid;
  clean_name text := btrim(coalesce(workspace_name, ''));
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if char_length(clean_name) not between 1 and 60 then
    raise exception 'workspace name must be 1-60 characters';
  end if;

  insert into public.workspaces (name, owner_id)
  values (clean_name, uid)
  returning id into ws_id;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (ws_id, uid, 'owner');

  insert into public.watchlists (workspace_id, name, is_default, created_by)
  values (ws_id, 'My Watchlist', true, uid);

  insert into public.research_pools (workspace_id, name, is_default, created_by)
  values (ws_id, 'My Research', true, uid);

  insert into public.backtest_library (workspace_id)
  values (ws_id);

  return ws_id;
end;
$$;

create or replace function public.accept_workspace_invite(invite_token text)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  uid uuid := auth.uid();
  user_email extensions.citext;
  inv public.workspace_invites%rowtype;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if invite_token is null or char_length(invite_token) < 20 then
    raise exception 'invalid invite token';
  end if;

  select p.email into user_email
  from public.profiles p
  where p.id = uid;

  if user_email is null then
    raise exception 'profile not found';
  end if;

  select * into inv
  from public.workspace_invites i
  where i.token_hash = encode(extensions.digest(invite_token, 'sha256'), 'hex')
  for update;

  if not found then
    raise exception 'invalid invite token';
  end if;

  if inv.expires_at <= now() then
    raise exception 'invite expired';
  end if;

  if lower(inv.email::text) <> lower(user_email::text) then
    raise exception 'invite email does not match the signed-in account';
  end if;

  if inv.accepted_at is not null then
    return inv.workspace_id;
  end if;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (inv.workspace_id, uid, inv.role)
  on conflict (workspace_id, user_id) do nothing;

  update public.workspace_invites
  set accepted_at = now()
  where id = inv.id;

  return inv.workspace_id;
end;
$$;


-- Keeps at least one owner and prevents admins from granting / removing owner.
create or replace function public.protect_workspace_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if old.role = 'owner' then
      if not public.is_ws_owner(old.workspace_id) then
        raise exception 'only the owner can remove an owner';
      end if;
      if exists (
        select 1 from public.workspaces w
        where w.id = old.workspace_id and w.owner_id = old.user_id
      ) then
        raise exception 'transfer workspace ownership before leaving';
      end if;
      if not exists (
        select 1 from public.workspace_members m
        where m.workspace_id = old.workspace_id
          and m.user_id <> old.user_id
          and m.role = 'owner'
      ) then
        raise exception 'workspace must keep at least one owner';
      end if;
    end if;
    return old;
  end if;

  if new.role = 'owner' and old.role <> 'owner'
     and not public.is_ws_owner(old.workspace_id) then
    raise exception 'only the owner can grant owner';
  end if;

  if old.role = 'owner' and new.role <> 'owner' then
    if exists (
      select 1 from public.workspaces w
      where w.id = old.workspace_id and w.owner_id = old.user_id
    ) then
      raise exception 'transfer workspace ownership before changing the owner role';
    end if;
    if not exists (
      select 1 from public.workspace_members m
      where m.workspace_id = old.workspace_id
        and m.user_id <> old.user_id
        and m.role = 'owner'
    ) then
      raise exception 'workspace must keep at least one owner';
    end if;
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

drop trigger if exists workspace_members_protect_owner on public.workspace_members;
create trigger workspace_members_protect_owner
  before update or delete on public.workspace_members
  for each row execute function public.protect_workspace_owner();

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists workspaces_set_updated_at on public.workspaces;
create trigger workspaces_set_updated_at
  before update on public.workspaces
  for each row execute function public.set_updated_at();

drop trigger if exists user_settings_set_updated_at on public.user_settings;
create trigger user_settings_set_updated_at
  before update on public.user_settings
  for each row execute function public.set_updated_at();

drop trigger if exists watchlists_set_updated_at on public.watchlists;
create trigger watchlists_set_updated_at
  before update on public.watchlists
  for each row execute function public.set_updated_at();

drop trigger if exists watchlist_groups_set_updated_at on public.watchlist_groups;
create trigger watchlist_groups_set_updated_at
  before update on public.watchlist_groups
  for each row execute function public.set_updated_at();

drop trigger if exists price_alerts_set_updated_at on public.price_alerts;
create trigger price_alerts_set_updated_at
  before update on public.price_alerts
  for each row execute function public.set_updated_at();

drop trigger if exists research_pools_set_updated_at on public.research_pools;
create trigger research_pools_set_updated_at
  before update on public.research_pools
  for each row execute function public.set_updated_at();

drop trigger if exists backtest_presets_set_updated_at on public.backtest_presets;
create trigger backtest_presets_set_updated_at
  before update on public.backtest_presets
  for each row execute function public.set_updated_at();

drop trigger if exists backtest_library_set_updated_at on public.backtest_library;
create trigger backtest_library_set_updated_at
  before update on public.backtest_library
  for each row execute function public.set_updated_at();

drop trigger if exists notification_preferences_set_updated_at on public.notification_preferences;
create trigger notification_preferences_set_updated_at
  before update on public.notification_preferences
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;

-- Profiles are readable by co-members, but users may only edit presentation fields.
revoke update on public.profiles from authenticated;
grant update (display_name, avatar_url, locale, timezone)
  on public.profiles to authenticated;
revoke update on public.workspaces from authenticated;
grant update (name, slug) on public.workspaces to authenticated;
revoke update on public.workspace_members from authenticated;
grant update (role) on public.workspace_members to authenticated;

grant execute on function public.is_ws_member(uuid) to authenticated;
grant execute on function public.is_ws_admin(uuid) to authenticated;
grant execute on function public.can_edit_ws(uuid) to authenticated;
grant execute on function public.is_ws_owner(uuid) to authenticated;
grant execute on function public.shares_workspace_with(uuid) to authenticated;
revoke all on function public.create_workspace(text) from public, anon;
grant execute on function public.create_workspace(text) to authenticated;
revoke all on function public.accept_workspace_invite(text) from public, anon;
grant execute on function public.accept_workspace_invite(text) to authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.protect_workspace_owner() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invites enable row level security;
alter table public.user_settings enable row level security;
alter table public.watchlists enable row level security;
alter table public.watchlist_groups enable row level security;
alter table public.watchlist_items enable row level security;
alter table public.price_alerts enable row level security;
alter table public.alert_events enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.research_pools enable row level security;
alter table public.research_pool_items enable row level security;
alter table public.backtest_presets enable row level security;
alter table public.backtest_library enable row level security;
alter table public.backtest_runs enable row level security;
alter table public.backtest_snapshots enable row level security;
alter table public.news_bookmarks enable row level security;
alter table public.share_links enable row level security;
alter table public.audit_logs enable row level security;
alter table public.job_runs enable row level security;

-- profiles -----------------------------------------------------------------

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.shares_workspace_with(id));

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- workspaces ---------------------------------------------------------------

drop policy if exists workspaces_select on public.workspaces;
create policy workspaces_select on public.workspaces
  for select to authenticated
  using (public.is_ws_member(id));

drop policy if exists workspaces_update on public.workspaces;
create policy workspaces_update on public.workspaces
  for update to authenticated
  using (public.is_ws_admin(id))
  with check (public.is_ws_admin(id));

drop policy if exists workspaces_delete on public.workspaces;
create policy workspaces_delete on public.workspaces
  for delete to authenticated
  using (owner_id = auth.uid());

-- members / invites --------------------------------------------------------

drop policy if exists workspace_members_select on public.workspace_members;
create policy workspace_members_select on public.workspace_members
  for select to authenticated
  using (public.is_ws_member(workspace_id));

-- Membership is only created by the security-definer RPCs (signup, create_workspace,
-- accept_workspace_invite), so an admin cannot force-add an arbitrary user.

drop policy if exists workspace_members_update on public.workspace_members;
create policy workspace_members_update on public.workspace_members
  for update to authenticated
  using (public.is_ws_admin(workspace_id))
  with check (public.is_ws_admin(workspace_id));

drop policy if exists workspace_members_delete on public.workspace_members;
create policy workspace_members_delete on public.workspace_members
  for delete to authenticated
  using (public.is_ws_admin(workspace_id));

drop policy if exists workspace_invites_admin on public.workspace_invites;
create policy workspace_invites_admin on public.workspace_invites
  for all to authenticated
  using (public.is_ws_admin(workspace_id))
  with check (
    public.is_ws_admin(workspace_id)
    and (role <> 'owner' or public.is_ws_owner(workspace_id))
  );

-- user settings ------------------------------------------------------------

drop policy if exists user_settings_own on public.user_settings;
create policy user_settings_own on public.user_settings
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- watchlists ---------------------------------------------------------------

drop policy if exists watchlists_select on public.watchlists;
create policy watchlists_select on public.watchlists
  for select to authenticated
  using (public.is_ws_member(workspace_id));

drop policy if exists watchlists_insert on public.watchlists;
create policy watchlists_insert on public.watchlists
  for insert to authenticated
  with check (public.can_edit_ws(workspace_id));

drop policy if exists watchlists_update on public.watchlists;
create policy watchlists_update on public.watchlists
  for update to authenticated
  using (public.can_edit_ws(workspace_id))
  with check (public.can_edit_ws(workspace_id));

drop policy if exists watchlists_delete on public.watchlists;
create policy watchlists_delete on public.watchlists
  for delete to authenticated
  using (public.can_edit_ws(workspace_id));

drop policy if exists watchlist_groups_select on public.watchlist_groups;
create policy watchlist_groups_select on public.watchlist_groups
  for select to authenticated
  using (public.is_ws_member(workspace_id));

drop policy if exists watchlist_groups_write on public.watchlist_groups;
create policy watchlist_groups_write on public.watchlist_groups
  for all to authenticated
  using (public.can_edit_ws(workspace_id))
  with check (public.can_edit_ws(workspace_id));

drop policy if exists watchlist_items_select on public.watchlist_items;
create policy watchlist_items_select on public.watchlist_items
  for select to authenticated
  using (public.is_ws_member(workspace_id));

drop policy if exists watchlist_items_write on public.watchlist_items;
create policy watchlist_items_write on public.watchlist_items
  for all to authenticated
  using (public.can_edit_ws(workspace_id))
  with check (public.can_edit_ws(workspace_id));

-- research pools ------------------------------------------------------------

drop policy if exists research_pools_select on public.research_pools;
create policy research_pools_select on public.research_pools
  for select to authenticated
  using (public.is_ws_member(workspace_id));

drop policy if exists research_pools_write on public.research_pools;
create policy research_pools_write on public.research_pools
  for all to authenticated
  using (public.can_edit_ws(workspace_id))
  with check (public.can_edit_ws(workspace_id));

drop policy if exists research_pool_items_select on public.research_pool_items;
create policy research_pool_items_select on public.research_pool_items
  for select to authenticated
  using (public.is_ws_member(workspace_id));

drop policy if exists research_pool_items_write on public.research_pool_items;
create policy research_pool_items_write on public.research_pool_items
  for all to authenticated
  using (public.can_edit_ws(workspace_id))
  with check (public.can_edit_ws(workspace_id));

-- backtest -----------------------------------------------------------------

drop policy if exists backtest_presets_select on public.backtest_presets;
create policy backtest_presets_select on public.backtest_presets
  for select to authenticated
  using (public.is_ws_member(workspace_id));

drop policy if exists backtest_presets_write on public.backtest_presets;
create policy backtest_presets_write on public.backtest_presets
  for all to authenticated
  using (public.can_edit_ws(workspace_id))
  with check (public.can_edit_ws(workspace_id));

drop policy if exists backtest_library_select on public.backtest_library;
create policy backtest_library_select on public.backtest_library
  for select to authenticated
  using (public.is_ws_member(workspace_id));

drop policy if exists backtest_library_write on public.backtest_library;
create policy backtest_library_write on public.backtest_library
  for all to authenticated
  using (public.can_edit_ws(workspace_id))
  with check (public.can_edit_ws(workspace_id));

drop policy if exists backtest_runs_select on public.backtest_runs;
create policy backtest_runs_select on public.backtest_runs
  for select to authenticated
  using (public.is_ws_member(workspace_id));

drop policy if exists backtest_runs_insert on public.backtest_runs;
create policy backtest_runs_insert on public.backtest_runs
  for insert to authenticated
  with check (public.can_edit_ws(workspace_id));

drop policy if exists backtest_runs_delete on public.backtest_runs;
create policy backtest_runs_delete on public.backtest_runs
  for delete to authenticated
  using (public.can_edit_ws(workspace_id));

drop policy if exists backtest_snapshots_select on public.backtest_snapshots;
create policy backtest_snapshots_select on public.backtest_snapshots
  for select to authenticated
  using (public.is_ws_member(workspace_id));

drop policy if exists backtest_snapshots_write on public.backtest_snapshots;
create policy backtest_snapshots_write on public.backtest_snapshots
  for all to authenticated
  using (public.can_edit_ws(workspace_id))
  with check (public.can_edit_ws(workspace_id));

-- personal data -------------------------------------------------------------

drop policy if exists price_alerts_own on public.price_alerts;
create policy price_alerts_own on public.price_alerts
  for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (workspace_id is null or public.is_ws_member(workspace_id))
  );

drop policy if exists alert_events_select on public.alert_events;
create policy alert_events_select on public.alert_events
  for select to authenticated
  using (user_id = auth.uid());

-- Alert events are inserted by the jobs Worker with the service role.

drop policy if exists notification_preferences_own on public.notification_preferences;
create policy notification_preferences_own on public.notification_preferences
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists push_subscriptions_own on public.push_subscriptions;
create policy push_subscriptions_own on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists news_bookmarks_own on public.news_bookmarks;
create policy news_bookmarks_own on public.news_bookmarks
  for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (workspace_id is null or public.is_ws_member(workspace_id))
  );

-- sharing / audit -----------------------------------------------------------

drop policy if exists share_links_write on public.share_links;
create policy share_links_write on public.share_links
  for all to authenticated
  using (public.can_edit_ws(workspace_id))
  with check (public.can_edit_ws(workspace_id));

-- Public share pages read through the Worker with the service role after
-- validating the token; they never query share_links with an anon session.

drop policy if exists audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (workspace_id is not null and public.is_ws_admin(workspace_id));

drop policy if exists audit_logs_insert on public.audit_logs;
create policy audit_logs_insert on public.audit_logs
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and (workspace_id is null or public.is_ws_member(workspace_id))
  );

-- job_runs has RLS enabled and no policies: service role only.

-- ---------------------------------------------------------------------------
-- Documentation
-- ---------------------------------------------------------------------------

comment on table public.profiles is
  'Mirror of auth.users with presentation fields; created by the auth trigger.';
comment on table public.workspaces is
  'Personal or team workspace; every shared resource hangs off workspace_id.';
comment on table public.workspace_members is
  'Roles: owner / admin / member / viewer. RLS uses security-definer helpers.';
comment on table public.user_settings is
  'Per-user UI preferences stored as versioned JSONB.';
comment on table public.watchlists is
  'Workspace-scoped lists; multiple per workspace, one default.';
comment on table public.price_alerts is
  'Personal price alerts; workspace_id is context only.';
comment on table public.alert_events is
  'Append-only trigger log, written by the jobs Worker (service role).';
comment on table public.backtest_library is
  'Current localStorage v2 backtest-library shape, stored as JSONB for Phase 1.';
comment on table public.share_links is
  'Tokenised read-only share links; token hash only, never the raw token.';
comment on table public.job_runs is
  'Service-role only heartbeat table for Cron / Queue jobs.';

notify pgrst, 'reload schema';
