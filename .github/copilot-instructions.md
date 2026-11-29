# Copilot instructions for TideWhale

## Project overview

This repository is a Next.js 16 (App Router) stock market dashboard for US equities. Market data comes from upstream providers and is normalized for the client. The app works anonymously with `localStorage`, and when `AUTH_ENABLED=1` it uses Supabase Auth/Postgres for user-generated data (watchlists, settings, alerts, research pool, backtests, shares, workspaces).

The important architecture is:

- `app/` contains the Next.js App Router entry points and API routes.
  - `app/page.tsx` is the entry page that renders the dashboard; `news/`, `earnings/`, `research/`, `backtest/`, `institutions/`, `team/`, `admin/` are the other pages.
  - `app/api/*/route.ts` contains public market endpoints (`quotes`, `chart`, `news`, `indices`, ...), auth endpoints, `/api/me/*` personal-data endpoints, `/api/workspaces/*` team endpoints, and internal/jobs endpoints.
- `components/` contains the client-side UI and polling logic.
  - `Dashboard.tsx` owns watchlist state, auto-refresh, chart selection, and the main rendering flow.
  - `PriceChart.tsx`, `Sparkline.tsx`, `SearchBox.tsx`, and `InsightPanel.tsx` are presentational pieces.
- `lib/` contains domain and data-source logic.
  - `lib/market.ts` is the orchestration layer for the actual fallback strategy.
  - `lib/yahoo.ts`, `lib/nasdaq.ts`, and `lib/sina.ts` are market-data adapters; `lib/llm.ts` and `lib/ai.ts` handle optional LLM insight/quote fallback.
  - `lib/cache.ts` implements the in-memory stale-while-revalidate cache.
  - `lib/types.ts` centralizes `RangeKey`, symbol validation, and shared market types.
  - `lib/http.ts` provides common API error handling and request parsing.
  - `lib/auth/`, `lib/*-cloud.ts` and `supabase/migrations/` implement the optional Supabase persistence layer.
- `workers/alerts/` is a separate Cloudflare Worker (Cron every 5 minutes) that evaluates price alerts server-side and sends email; it is deployed independently with `npm run deploy:alerts`.

The data-source strategy is the main product behavior:

1. Prefer Yahoo Finance for quotes and intraday charts.
2. Fall back to Nasdaq when Yahoo is rate-limited or unavailable; Sina covers some indices/market panels.
3. Optionally use an LLM as the last-resort quote provider (`QUOTE_LLM_*`, default `deepseek`) or for AI insight (`LLM_*`, default `perplexity`); all providers are OpenAI-compatible via `lib/llm.ts`.
4. Preserve the current provider label in API responses (`X-Data-Source` and `provider` fields) so the UI can accurately show data provenance.

## Internationalization (mandatory for every feature)

Every user-facing string must work in **简体中文 / 繁體中文 / English**. This applies to any new feature, panel, tooltip, toast, empty state or error message.

- Render text through `t()` from `lib/i18n.ts` (`const { t } = useI18n();`). Never hard-code Chinese in JSX text, `aria-label`, `title`, or `placeholder`.
- Add the Chinese source string as a key to **both** dictionaries (`ZH_HANT` and `EN`) inside `lib/i18n.ts` in the same change. Untranslated keys silently fall back to Chinese, which counts as a bug.
- Labels that come from data/config modules (range labels, indicator names, sector/index names, session labels) must be wrapped at render time, e.g. `{t(RANGE_CONFIG[key].label)}`.
- Run `npm run check:i18n` before finishing. It must report `0 missing` and `覆盖率约 100%`; use `npm run check:i18n -- --strict` to fail on gaps (suitable for CI).
- When adding a panel, sanity-check it in all three locales: `zh-Hans`, `zh-Hant` and `en` (the switcher lives in `components/LocaleSwitcher.tsx`).

### 中文说明（同上）

新增任何功能都必须同时提供 **简体 / 繁体 / 英文** 三套文案：界面文案一律走 `t()`，并在 `lib/i18n.ts` 的两本词典里同时补 key；提交前运行 `npm run check:i18n`，要求 0 缺失、覆盖率 100%。

Use these commands:

```bash
npm install
cp .env.example .env.local   # optional: only needed for LLM features (see lib/llm.ts)
npm run dev
```

Local gates (all must pass before opening a PR; the workflow below requires the same list):

```bash
npm run typecheck   # tsc --noEmit
npm test            # scripts/test.mjs bundles tests/*.test.ts with esbuild, then runs node --test
npm run check:i18n  # three-locale coverage: must report 0 missing and ~100%
```

Build validation:

```bash
npm run build       # next build only: local `npm start` / Vercel
npm run build:cf    # next build + OpenNext: required before deploying to Cloudflare Workers
```

`npm run dev` and `npm test` work without any API key. There is no ESLint/Prettier configuration and no Jest/Vitest runner: unit tests live in `tests/*.test.ts` and are executed by `scripts/test.mjs` through `node --test`.

## Local tooling setup (issue / PR workflow)

The workflow below uses the GitHub CLI. Install and authenticate once; afterwards every `gh` call and `git push` runs non-interactively:

```bash
winget install --id GitHub.cli -e   # Windows; brew install gh / apt install gh elsewhere
gh auth login --web --git-protocol https
gh auth setup-git                   # routes git credentials through gh so push never prompts
```

If `gh` is missing, do **not** hand-roll REST calls with a token pulled from the git credential manager: that path triggers an interactive OAuth prompt on every request.

## Cross-platform script rules

Everything under `scripts/` must run on Windows, macOS and Linux (this repo is developed on both Windows and Linux agents):

- take file names with `basename()` from `node:path`, never `path.slice(path.lastIndexOf("/") + 1)`;
- resolve the repo root with `fileURLToPath(new URL("..", import.meta.url))`, never `new URL("..", import.meta.url).pathname` (on Windows the latter yields `/D:/...` and breaks after `path.join()`);
- compose paths with `join()` instead of hard-coded `/`.

## Key conventions

- This project is Next.js App Router + TypeScript; avoid introducing separate server frameworks or ad hoc server code when a route or helper in `app/` or `lib/` already fits.
- Symbol handling is normalized centrally. Do not bypass `normalizeSymbol()` or `isValidSymbol()` when validating user input or watchlist entries.
- Keep API endpoints and shared types aligned with `lib/types.ts`. New ranges must be added to `RANGE_KEYS` and `RANGE_CONFIG`, and UI code should consume those shared values instead of inventing local range definitions.
- Keep the upstream fallback chain consistent: whenever a market provider fails, prefer the existing ordered behavior in `lib/market.ts` rather than adding a parallel source ad hoc.
- This repo uses a process-local in-memory cache (`lib/cache.ts`) for a performance optimization. Changes should preserve stale-while-revalidate semantics rather than replacing the cache behavior with a different mechanism.
- Anonymous mode still runs without a database and uses browser/localStorage. When `AUTH_ENABLED=1`, user-generated data is persisted through `/api/me/*` + Supabase/RLS (`supabase/migrations/`); do not add a separate backend datastore. Market data remains cache-only and is never stored in Postgres.
- Node runtime is required for API handlers; keep `runtime = "nodejs"` and avoid Edge Runtime assumptions unless the repo explicitly changes.
- For chart/quote endpoints, preserve the existing provider metadata (`provider`, `stale`, `cached`, `X-Data-Source`) so the frontend can correctly show freshness and source labels.

## Working rules for this codebase

- Prefer single-file, focused edits in the existing module layout instead of introducing new architectural layers.
- When changing data-source logic, verify both the fallback path and the request error path; this app is sensitive to rate limiting and upstream outages.
- Keep the stock feature behavior aligned with README expectations: Yahoo first, Nasdaq fallback (plus Sina for some indices), optional LLM quote fallback (`QUOTE_LLM_*`, default DeepSeek) and optional AI insight (`LLM_*`, default Perplexity, or any OpenAI-compatible provider).
- If a new route is added, keep the file under `app/api/` and reuse `jsonError()` / `errorStatus()` from `lib/http.ts` instead of custom ad hoc error responses.
- Stay consistent with the naming and semantics already in `lib/types.ts` for `RangeKey`, `Quote`, `ChartResponse`, and `InsightResponse`.

## Workflow (mandatory)

**Never push directly to `main`; every change goes through a branch + PR.** Small doc/code changes do not
require an issue first — open one only when the work needs discussion, spans multiple PRs, or is a
bug report worth tracking.

1. Branch from up-to-date `main`: `feat/<short>`, `fix/<short>`, `chore/<short>` or `docs/<short>`
   (`cline/<short>` also works — older agents used it).
2. Run the local gates before opening the PR: `npm run typecheck`, `npm test`, `npm run check:i18n`;
   add `npm run build` when app routes, metadata or UI output change.
3. Open the PR with the change + verification evidence in the body (`gh pr create --body-file` is the
   reliable way on Windows — inline backticks get eaten by PowerShell).
4. Wait for the **CI check** (`.github/workflows/ci.yml`, ~30s) to go green, then merge it yourself:
   `gh pr merge <n> --squash --delete-branch` (this repo squash-merges).
   The `Workers Builds` check failing on a **PR** is cosmetic and must not block the merge — see
   "Deploy" below.
5. After merge: `git fetch --prune origin && git checkout main && git pull --ff-only`, then run the
   cleanup checklist in `docs/operations/git-hygiene.md` (branches, stash, `refs/agents/*`,
   `refs/cline/*` checkpoint refs, `git gc`).

**Hand the merge back to the human only when:**

- the request or design is ambiguous, or involves a trade-off that needs a decision;
- the change is destructive (dropping/rewriting data, changing public APIs, touching CI/CD secrets);
- the fix needs platform-side action (Cloudflare Dashboard build commands, DNS, secrets, billing);
- local gates keep failing after a genuine fix attempt.

## Deploy (Cloudflare Workers)

- Build command in Workers Builds: `npm run build:cf` (plain `npm run build` only produces `.next`).
- Deploy command: `npx wrangler deploy --keep-vars`.
- **Never run a bare `npx wrangler deploy` for production.** It clears the plain-text variables that
  used to live only in the Dashboard (that is how `/api/health` started returning 503 once). Non-secret
  vars now live in `wrangler.jsonc` → `vars`, so any deploy carries them; `wrangler secret` values are
  never removed by a deploy. See the "运行时变量" note in README.
- **PR preview builds fail on purpose-ish**: Cloudflare runs the default preview command
  (`npx wrangler versions upload`) against a preview Worker whose name (`data-insider-<branch>`) does not
  match `wrangler.jsonc`, so the last 5 seconds of the build fail. Production (`main`) builds and
  auto-deploys fine. Use the staging Worker (`npm run deploy:staging`) when you need to see a PR live.
- The alerts Worker (`workers/alerts/`) is deployed separately with `npm run deploy:alerts`, runs on a
  5-minute cron and only pulls quotes during US trading hours (`ALERT_MARKET_HOURS`).
- After any deploy, verify: `curl -s https://offlineinvest.com/api/health` → `status: ok`, and
  `npx wrangler versions view <id> --name data-insider` → 7 secrets + 7 environment variables.

## Repo-specific notes

- LLM keys are optional. The app must stay fully usable without them; AI features degrade gracefully.
  Providers are configured through `LLM_PROVIDER` / `LLM_MODEL` / `LLM_BASE_URL` (insight) and `QUOTE_LLM_PROVIDER` / `QUOTE_LLM_MODEL` / `QUOTE_LLM_BASE_URL` (quote fallback).
  `LLM_API_KEY` works for every provider; provider-specific keys are `PERPLEXITY_API_KEY` / `DEEPSEEK_API_KEY` / `CUSTOM_LLM_API_KEY`. There is no `PERPLEXITY_MODEL` variable; use `LLM_MODEL` (see `lib/llm.ts`).
- `README.md` is the source of truth for product behavior and the environment-variable contract.
- **Docs map**: start from `docs/README.md` — it says which doc to read when (contract / runbook /
  history) and the maintenance rules (single source of truth, no copies of workflow files, keep
  histories in `lessons-learned.md` instead of bloating README).
- Validation signals: `npm test` (unit tests in `tests/`), `npm run typecheck`, `npm run build`, `npm run check:i18n`.
