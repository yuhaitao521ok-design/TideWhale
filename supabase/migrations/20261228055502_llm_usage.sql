-- Daily AI usage counters behind the console charts.
--
-- One row per (UTC+8 day, feature, model, outcome); the app adds 1 per model
-- request through `record_llm_call`. Only counters: no user, symbol or prompt.
-- Small by construction, so it needs no pruning.

create table if not exists public.llm_usage_daily (
  day date not null,
  feature text not null check (feature in ('insight', 'picks', 'quote', 'translate')),
  model text not null check (char_length(model) between 1 and 200),
  outcome text not null check (outcome in ('ok', 'quota', 'busy', 'timeout', 'failed')),
  calls integer not null default 0 check (calls >= 0),
  primary key (day, feature, model, outcome)
);

alter table public.llm_usage_daily enable row level security;

comment on table public.llm_usage_daily is
  'AI requests per UTC+8 day, feature, model and outcome. Service role only.';

revoke all on table public.llm_usage_daily from anon, authenticated;
grant select, insert, update, delete on table public.llm_usage_daily to service_role;

create or replace function public.record_llm_call(p_feature text, p_model text, p_outcome text)
returns void
language sql
security invoker
set search_path = public
as $$
  insert into public.llm_usage_daily as u (day, feature, model, outcome, calls)
  values ((now() at time zone 'Asia/Shanghai')::date, p_feature, p_model, p_outcome, 1)
  on conflict (day, feature, model, outcome) do update set calls = u.calls + 1;
$$;

revoke all on function public.record_llm_call(text, text, text) from public, anon, authenticated;
grant execute on function public.record_llm_call(text, text, text) to service_role;

notify pgrst, 'reload schema';
