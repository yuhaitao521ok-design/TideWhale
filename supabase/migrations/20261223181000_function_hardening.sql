-- Harden helper functions flagged by Supabase advisors.
-- Idempotent: safe to re-run. Does not change function bodies.
--
-- 1. public.set_updated_at() had a mutable search_path.
-- 2. SECURITY DEFINER helpers were executable by PUBLIC / anon.
--    authenticated + service_role keep EXECUTE so RLS policies keep working.

alter function public.set_updated_at() set search_path = public;

revoke all on function public.is_ws_member(uuid) from public, anon;
revoke all on function public.is_ws_admin(uuid) from public, anon;
revoke all on function public.can_edit_ws(uuid) from public, anon;
revoke all on function public.is_ws_owner(uuid) from public, anon;
revoke all on function public.shares_workspace_with(uuid) from public, anon;

grant execute on function public.is_ws_member(uuid) to authenticated, service_role;
grant execute on function public.is_ws_admin(uuid) to authenticated, service_role;
grant execute on function public.can_edit_ws(uuid) to authenticated, service_role;
grant execute on function public.is_ws_owner(uuid) to authenticated, service_role;
grant execute on function public.shares_workspace_with(uuid) to authenticated, service_role;

-- Dashboard-created event trigger helper; skip when the local/dev database
-- never installed it. Not used by RLS checks, so authenticated does not need it.
do $$
begin
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'rls_auto_enable'
      and pg_get_function_identity_arguments(p.oid) = ''
  ) then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated';
    execute 'grant execute on function public.rls_auto_enable() to service_role';
  end if;
end;
$$;

notify pgrst, 'reload schema';
