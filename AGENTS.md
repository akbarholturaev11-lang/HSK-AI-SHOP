# AGENTS.md — HSK AI Shop

Read `PLAN.md` and `openspec/changes/hsk-ai-shop-discovery/` before changing anything.
The shop is live at https://shop.hskai.app: the owner opened it on 2026-12-28 and the work has started.
What is open and what is not built yet is in `open-decisions-register.md`, section "Launch". A merge into
`main` releases the shop, so merge only with the owner's word and green CI. Design fixes go into code, not Penpot.
Do not tick boxes in `openspec/.../tasks.md`; evidence goes in the pull request.

## Layout

- `shared/` — API contract: zod schemas (`src/api.ts`) and `openapi.yaml`.
- `backend/` — Hono Worker (`src/index.ts`), binding checks (`src/env.ts`),
  guarded write helper (`src/db.ts`), access policy and credentials (`src/auth/`),
  `wrangler.jsonc` (local resources only).
- `frontend/` — React + Vite + Tailwind: the storefront and the owner panel.
- `migrations/` — D1 migrations, applied in file-name order.
- `scripts/check-secrets.mjs` — credential scan over tracked files.

## Commands (Node 22)

```sh
npm ci                 # exact install from package-lock.json
npm run lint           # eslint, whole repo
npm run typecheck      # tsc in every workspace
npm test               # vitest in every workspace (backend uses a local Miniflare D1)
npm run build          # frontend bundle first, then Worker asset packaging dry-run
# For a same-origin isolated Worker + Vite build (stop Vite on 5173 first):
npm run db:migrate:local -w backend
npm run dev -w backend -- --port 5173
npm run check:secrets  # fails on credential-looking strings
npm run check:deps     # npm audit, high and above
```

Set `WRANGLER_SEND_METRICS=false` when running wrangler locally.

## Rules

- The Shop never uses the parent bot's Worker, D1, R2, secrets or Telegram tokens.
  `validateWranglerConfig` and `validateEnv` enforce this; keep their tests green.
- `wrangler.jsonc` is for local work only; production settings are in `wrangler.production.jsonc`.
- Do not hold a finished part closed "until launch": the shop has launched. Close a part only for a real
  reason (it is not built, a fact or a setting is missing, or money, customer data or Sharia rules need it),
  and say that reason in the text the buyer sees.
- The storefront opens fast (owner, 2026-12-28), so keep these five:
  - A public page reads the database in one trip however many goods there are (`backend/src/catalog/read.ts`). Never query inside a loop over goods.
  - The page itself carries its waiting picture, first data and first photos (`backend/src/seo/first-paint.ts`, `routes.ts`). Change them together with the screen they stand for.
  - Nothing blocks the first drawing: no stylesheet link, no script it depends on. iPhone Safari also draws nothing below about 200 characters.
  - A screen that is not Home, search or a product is a `laterView`, fetched in the background after the first page.
  - Check a change to any of this in Safari on an iOS simulator with the script held back; Chromium and Playwright's WebKit do not show the problem.
- Every API route lives under `/api/v1`. New route groups deny by default.
- The owner has two doors: the Shop's own passkey session and the admin panel in HSK AI. Both use `backend/src/auth/owner-guard.ts`;
  do not test `via` in a route. Through the panel, what publishes or removes, or touches money, a limit or a receiving account needs a
  passkey for that exact content. `owner-guard.test.ts` lists every owner write and fails until a new one is sorted. Agent connections stay in the Shop.
- **Standalone Shop admin UI is frozen (owner, 2026-12-30):** Do NOT build new screens, panels, or features in `frontend/src/admin/*` (`shop.hskai.app/admin/*`). All owner admin UI development goes into the connected HSK AI Admin Panel (`hskai.app/admin/` in `HSK-AI`); once HSK AI's admin panel is complete, the Shop's standalone admin UI will be closed (only agent connections stay in the Shop).
- **Mandatory reuse & anti-duplication check before every task (owner, 2026-12-30):** Before starting any task or writing any code, inspect what already exists across **both** `HSK AI SHOP` (backend routes, services, migrations, storefront) and the connected `HSK-AI` admin PWA (`app/static/admin-pwa/app.js`, `shop.js`, `app/admin_api/pwa_shop_bridge.py`), and explicitly ask: *"What of this is already ready, and what already exists in the project that I can reuse without duplicating?"* Never re-implement or duplicate existing logic or UI.
- Every state write goes through `guardedWrite` with an expected revision and an
  `Idempotency-Key`.
- Customer storefront and listing content: TJ first, RU second. The owner-approved standalone admin redesign uses Uzbek Cyrillic for operator UI; do not change the customer locale, listing data contract, or auth.

## Agent Continuation, Ordered Failover & Verified Lessons (S06.07a / S06.07b)

- **Single canonical entrypoint:** All compatible subscription-first agent clients read the same repository rules (`AGENTS.md`, `PLAN.md`) and D1 durable job checkpoints (`agent_jobs`, `job_outputs`) via the shared `runJobCommand` layer (REST `/api/v1/agent/jobs/*` and MCP adapter). Never add a second scheduler, paid model API fallback, or private memory server.
- **Ordered failover (`backend/src/jobs/dispatch.ts`):** Recoverable runner failures (`quota_exhausted`, `runner_start_failed`, `runner_interrupted`, `runner_timeout`, `rate_limited`) release or expire the old lease so the next eligible independent backup resumes the same `job_id` with a strictly higher `lease_generation` (stale writes are fenced). Shared source outages, unresolved business authorization, policy pauses, or `PENDING`/`UNKNOWN` external effects never fail over blindly — they block with one actionable owner Telegram escalation.
- **Partial owner continuation:** The authenticated owner can take over (`takeOver`) any unfinished job at any point without AI, keep saved verified outputs, fence prior runners, and later hand back (`handBack`) the same record.
- **Verified shared lessons:** Reusable lessons belong in Git (never secrets or PII) and must record `cause`, `fix`, and a concise `evidenceRef`. Unverified hypotheses stay untrusted; stale lessons are corrected via normal review and CI.
