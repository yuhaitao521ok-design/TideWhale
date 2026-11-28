-- Platform-level roles (console access + VIP tiers).
--
-- Separate from `workspace_members.role` on purpose:
--   * workspace roles describe what you can do inside one team;
--   * platform roles describe what you can see/do across the whole site.
--
--   super_admin : full console + can grant/revoke roles (delegation)
--   admin       : read-only console
--   vip1..vip3  : no console access (reserved for future feature gating)
--
-- Only `service_role` touches this table: RLS is enabled with **no policies**,
-- so the browser can never read or write it directly.

create table if not exists public.platform_members (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  role text not null check (role in ('super_admin', 'admin', 'vip1', 'vip2', 'vip3')),
  note text,
  granted_by uuid references public.profiles (id) on delete set null,
  granted_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists platform_members_role_idx
  on public.platform_members (role);

alter table public.platform_members enable row level security;

comment on table public.platform_members is
  'Site-wide roles: super_admin (manage), admin (read-only console), vip1-3. Service role only.';

insert into public.platform_members (user_id, role, note)
select p.id, 'super_admin', 'bootstrap'
from public.profiles p
where lower(p.email::text) = 'yuhaitao521ok@gmail.com'
on conflict (user_id) do update
  set role = 'super_admin',
      updated_at = now();

notify pgrst, 'reload schema';
