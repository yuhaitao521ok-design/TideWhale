-- Account bans (platform level).
--
-- The *enforcement* is Supabase Auth: the console calls the admin API with
-- `ban_duration` so refresh tokens stop working. This table only records the
-- reason/actor so the console can show "已封禁" and the audit trail has context.

create table if not exists public.account_bans (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  reason text,
  banned_by uuid references public.profiles (id) on delete set null,
  banned_at timestamptz not null default now()
);

alter table public.account_bans enable row level security;

comment on table public.account_bans is
  'Platform-level bans; enforcement via Supabase Auth admin API, this table is the log.';

notify pgrst, 'reload schema';
