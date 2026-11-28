-- Grant table privileges to `service_role` for the two platform tables.
--
-- Why this is needed:
--   `20261128150000_platform_roles.sql` and `20261128160000_account_bans.sql`
--   created their tables with RLS enabled and **no policies** (correct: only the
--   service role may touch them). But RLS is a *second* gate — the role still
--   needs table-level privileges. Those two tables ended up with only
--   REFERENCES / TRIGGER / TRUNCATE, so every PostgREST call via the secret key
--   failed with:
--
--     {"code":"42501","message":"permission denied for table platform_members"}
--
--   Symptom in the console: every account showed「普通用户」(the role lookup
--   returned 403, `rows()` fell back to []), role changes could not be saved and
--   ban reasons were never recorded (the Auth ban itself still went through).
--
-- Re-runnable on purpose: `grant` is idempotent.

grant select, insert, update, delete on table public.platform_members to service_role;
grant select, insert, update, delete on table public.account_bans to service_role;

-- Keep the browser roles locked out even if someone later adds a permissive
-- policy by mistake: no grants for anon / authenticated at all.
revoke all on table public.platform_members from anon, authenticated;
revoke all on table public.account_bans from anon, authenticated;

notify pgrst, 'reload schema';
