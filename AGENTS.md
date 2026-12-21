# AGENTS.md — HSK AI Shop

Read `PLAN.md` and `openspec/changes/hsk-ai-shop-discovery/` before changing anything.
PLAN.md still says implementation is not authorized beyond the P1 skeleton. The owner authorized code for
scope `laklak,custom` on 2026-12-18 (task 1.8 in `open-decisions-register.md`); design fixes go into code,
not Penpot. Release flags stay `false`, and there is no deploy, merge or live credential.
Do not tick boxes in `openspec/.../tasks.md`; evidence goes in the pull request.

## Layout

- `shared/` — API contract: zod schemas (`src/api.ts`) and `openapi.yaml`.
- `backend/` — Hono Worker (`src/index.ts`), binding checks (`src/env.ts`),
  guarded write helper (`src/db.ts`), access policy and credentials (`src/auth/`),
  `wrangler.jsonc` (local resources only).
- `frontend/` — React + Vite + Tailwind shell. No product screens yet.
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
- No `account_id`, `routes` or named environments in `wrangler.jsonc` until a
  deploy step is approved.
- All release flags stay `false`.
- Every API route lives under `/api/v1`. New route groups deny by default.
- Every state write goes through `guardedWrite` with an expected revision and an
  `Idempotency-Key`.
- Customer storefront and listing content: TJ first, RU second. The owner-approved standalone admin redesign uses Uzbek Cyrillic for operator UI; do not change the customer locale, listing data contract, or auth.

## Agent Continuation, Ordered Failover & Verified Lessons (S06.07a / S06.07b)

- **Single canonical entrypoint:** All compatible subscription-first agent clients read the same repository rules (`AGENTS.md`, `PLAN.md`) and D1 durable job checkpoints (`agent_jobs`, `job_outputs`) via the shared `runJobCommand` layer (REST `/api/v1/agent/jobs/*` and MCP adapter). Never add a second scheduler, paid model API fallback, or private memory server.
- **Ordered failover (`backend/src/jobs/dispatch.ts`):** Recoverable runner failures (`quota_exhausted`, `runner_start_failed`, `runner_interrupted`, `runner_timeout`, `rate_limited`) release or expire the old lease so the next eligible independent backup resumes the same `job_id` with a strictly higher `lease_generation` (stale writes are fenced). Shared source outages, unresolved business authorization, policy pauses, or `PENDING`/`UNKNOWN` external effects never fail over blindly — they block with one actionable owner Telegram escalation.
- **Partial owner continuation:** The authenticated owner can take over (`takeOver`) any unfinished job at any point without AI, keep saved verified outputs, fence prior runners, and later hand back (`handBack`) the same record.
- **Verified shared lessons:** Reusable lessons belong in Git (never secrets or PII) and must record `cause`, `fix`, and a concise `evidenceRef`. Unverified hypotheses stay untrusted; stale lessons are corrected via normal review and CI.
