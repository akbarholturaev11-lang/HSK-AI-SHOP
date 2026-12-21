# HSK AI SHOP: Cloud Code handoff

Use this branch to read the handoff. Start implementation from fresh `origin/main` in a new work branch. This document is a dated starting point (2026-12-21), not a second plan or a claim that all work is ready.

## Start here

1. Read [AGENTS.md](../../AGENTS.md), [PLAN.md](../../PLAN.md), and the [OpenSpec change](../../openspec/changes/hsk-ai-shop-discovery). Use its [tasks](../../openspec/changes/hsk-ai-shop-discovery/tasks.md), [design](../../openspec/changes/hsk-ai-shop-discovery/design.md), and [open decisions](../../openspec/changes/hsk-ai-shop-discovery/open-decisions-register.md). The individual spec scenario's **WHEN/THEN** defines acceptance; a mockup or a passing unit test is not a complete substitute.
2. Read [shop-scenarios.json](shop-scenarios.json) for all 312 canonical IDs. Each `acceptance_ref` is a repository-root-relative path and line in the pinned spec. `number` is the inventory ordinal, not a pull request number. Prefer `continuation.result` when present, then `verification.result`; top-level `continuation_review` explains the adjusted counts. The original `status` and `verification_run` are historical. A local PASS is not a live acceptance result.
3. Shop owns its routes, data and user journeys. Unified sign-in or shared admin entry in the parent HSK AI app belongs to the separate parent-app workstream. Treat it as an integration dependency, not a reason to add a parallel sign-in.

## Release baseline

- [PR #21](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/pull/21) passed [PR CI](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/actions/runs/50824416312) on `3bf60a92a9669434285503493624a98798acbefb`. It was squash-merged as [`f0d4e15`](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/commit/f0d4e150719febf735b3c980b7e3547cb64e09e2) with the same tested tree. The set of 67 migrations did not change. A merge and a green PR check are not a deployment: check the [main release run](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/actions/runs/50826413118) and the applicable post-release checks separately. Use the repository's [release guide](../shop-production-release.md).
- Scenario 175 (`orders-and-quotes:131`) has separate local acceptance evidence. Its source and migration `migrations/0092_saved_address_edit_guard.sql` are preserved at [held commit `09f9a7e`](https://github.com/akbarholturaev11-lang/HSK-AI-SHOP/tree/09f9a7e170987e4188daa204cad7da68bb0e8f60) on `hold/shop-s175-address-edit-migration-0092`. It was excluded from #21. Do not treat it as on main or live, automatically cherry-pick it, or run its migration without a separately reviewed release and owner approval.
- The handoff branch contains only these documentation files. No production credentials, service configuration or local artifacts are needed to begin.

## Work through the remaining scenarios

The status snapshot is **121 local pass, 147 partial, 44 blocked, 0 untested**. These are historical local or isolated-fixture dispositions, not 312 live tests and not a statement that every test ran against the release commit. This handoff intentionally does not include private test evidence. Each open row has a scenario-specific `next_verification` derived from the public acceptance contract, not a list of diagnosed defects. For a blocked row, use it after the prerequisite is approved and available.

| Ledger status | Next action |
| --- | --- |
| `local_pass` | Keep regression coverage; rerun on material changes. A row marked `held-branch-only` stays out of release. |
| `partial` | Read the linked scenario. Write down the precise **THEN** you have not established and prove it through the existing entry point with isolated data. |
| `blocked` | Identify the missing approval, external dependency, decision, or device evidence from the plan. Keep that part blocked until it is supplied. |
| `untested` | Run the full referenced acceptance path before assigning any result. |

For a quick recheck, start with the linked targets for inventory items 1, 5, 75, 140, 142 and 295 as their prerequisites permit. Append evidence to the appropriate test or review record, not to the historical snapshot.

Choose one unblocked scenario at a time in the plan's dependency order. Trace the existing UI and server path before writing code. Reproduce an ordinary functional gap on an isolated fixture, make the smallest change at the existing entry point, and retest the affected regression and negative branches. Record scenario ID, exact commit, test environment, result, and what remains unverified. Local browser emulation is not physical iPhone evidence; synthetic payment, carrier, marketplace or bot evidence is not a live transaction. Do not invent product decisions, fill in missing provider evidence with fixtures in production, or publish private test traces. Stop only the affected gated path and continue independently testable work.

## Local validation

Use Node 22 as pinned in [.github/workflows/shop-ci.yml](../../.github/workflows/shop-ci.yml). Run offline/local fixtures, not production write checks.

```sh
git fetch --no-tags origin main
git switch -c work/shop-next-scenario origin/main
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run check:secrets
npm run check:deps
node --test .github/scripts/shop-bootstrap.test.mjs
npx --yes --package=@fission-ai/openspec@2.0.0 openspec validate hsk-ai-shop-discovery --strict
```

For a focused change, run the matching tests and the mounted UI path first, then the local gates above. `node scripts/shop-scenario-inventory.mjs` regenerates the canonical ID and acceptance map. It does not mark tests passed, and the portable handoff ledger is not input for that script's separate evidence schema. Use an ordinary PR with exact green CI. Verify merge and deployment separately; use a separately approved release for migrations or live service changes.
