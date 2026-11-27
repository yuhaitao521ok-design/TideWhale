-- Phase 3: read-only share links.
--
-- `share_links` exists since Phase 0 (token_hash only, never the raw token).
-- Add the frozen snapshot so a shared page never reads live workspace tables
-- (links keep showing what was shared even if the list changes or is deleted).
-- Public pages read this row with the service role after hashing the token.

alter table public.share_links
  add column if not exists snapshot jsonb not null default '{}'::jsonb;

alter table public.share_links
  add column if not exists last_viewed_at timestamptz;

comment on column public.share_links.snapshot is
  'Phase 3: frozen JSON snapshot rendered by /s/<token> (never live tables).';
comment on column public.share_links.last_viewed_at is
  'Phase 3: last time the public share page was opened.';

notify pgrst, 'reload schema';
