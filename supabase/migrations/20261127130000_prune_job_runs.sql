-- Phase 3 ops: keep `job_runs` bounded.
--
-- The alerts Worker writes one heartbeat row per minute (~1440/day), which adds
-- up forever. `prune_job_runs` deletes rows older than N days (clamped 1..365).
-- The Worker calls it at most once per 12h, using a `job_runs` marker row.

create index if not exists job_runs_started_at_idx
  on public.job_runs (started_at);

create or replace function public.prune_job_runs(p_keep_days integer default 7)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  keep integer := greatest(1, least(coalesce(p_keep_days, 7), 365));
  deleted integer;
begin
  delete from public.job_runs r
  where r.started_at < now() - make_interval(days => keep);

  get diagnostics deleted = row_count;
  return deleted;
end;
$$;

comment on function public.prune_job_runs(integer) is
  'Phase 3 ops: delete job_runs older than N days (1-365), returns deleted count.';

revoke all on function public.prune_job_runs(integer) from public, anon, authenticated;
grant execute on function public.prune_job_runs(integer) to service_role;

notify pgrst, 'reload schema';
