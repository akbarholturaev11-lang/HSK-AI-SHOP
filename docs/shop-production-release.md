# Shop production release

This sequence implements PLAN S02.01a, S13.04a and S17.04a. It is not
authorization to open the storefront or turn on a feature.

1. Keep repository variable `SHOP_PRODUCTION_RELEASE_ENABLED` unset or
   `false` until release readiness is accepted. Protect `main` with the app and
   OpenSpec CI, required pull-request review and no bypass. Review the code
   through GitHub CI/S1 before merging. Restrict the GitHub `production`
   environment to `main`; use an owner reviewer for initial release where
   available. If environment protection or branch review cannot be enforced,
   leave the switch off and do not install the deploy credential.
2. After verifying the release, add secret `SHOP_CLOUDFLARE_API_TOKEN`
   directly in GitHub's `production` environment. Use an account-owned
   Cloudflare token with Editor access to the **existing** `hsk-ai-shop-api`
   Worker only. No account admin, DNS, route, D1 or R2 grant is intended.
   Do not put it in source, a command argument, or chat. Provisioning and
   routing stay outside automatic deployment.
3. From the reviewed candidate on the isolated setup, run
   `node .github/scripts/shop-release.mjs migration-manifest`. It emits the
   numbered .sql filenames in application order and a SHA-256 of ordered
   `[filename, SHA-256(file bytes)]` pairs encoded as compact JSON. Compare the
   names in order with the **production Shop D1** journal using the authorized
   operator connection:
   `SELECT name FROM d1_migrations ORDER BY id;`. Verify that the SQL files
   are the same reviewed bytes used when applying those entries. Only then
   enter the manifest SHA-256 as the GitHub **environment variable**
   `production / SHOP_D1_VERIFIED_MIGRATIONS_SHA256`.
4. For a changed/missing migration, leave automated release disabled; review
   the migration and recovery plan, rehearse on an isolated copy, apply only the
   explicitly approved files against the exact production D1, and check the
   journal again before replacing the pin. Re-verify the journal and
   install/recovery evidence after any restore or manual schema change. The pin
   blocks changed migration source; it does **not** detect remote drift by
   itself. Never add a D1 mutation credential or an automatic migrate step to
   this workflow.
5. Enable the repository switch only with owner approval once applicable
   launch evidence is accepted (including production owner access and
   recovery, applicable payments/cargo/customer policy and notification
   prerequisites). The next `main` push runs both gates on its own immutable
   SHA. Only a current `main` SHA may deploy, and only through the protected
   environment. The candidate is uploaded as a version and verified at 100%
   before checking public HTTPS health and the rendered store shell. No
   Worker route, DNS, Cron, D1/R2 data or preview is changed by the release
   workflow; `shop.hskai.app` remains Cloudflare-managed and
   `workers.dev`/previews must remain off. `RELEASE_FLAGS` is `{}`;
   parent SSO or other integrations do not activate through this workflow.
6. A smoke failure after deployment means the Worker might already be
   running the candidate. Disable the repository switch, inspect the exact
   version and logs, and use the approved S13.04a rollback if appropriate.
   Do not blindly roll back the database or replay financial effects. Keep
   payments/dispatch closed if evidence or recovered data are uncertain.

### Catalog snapshot to HSK AI (PLAN S12.04g)

The code ships closed. Opening it takes the owner's permission for each step,
in this order, after the HSK AI version that knows `offers[].video` is live:

1. Review migration `0095_product_videos.sql`, apply it by step 4 above and
   replace the manifest pin.
2. Create an Ed25519 pair for this purpose only; never reuse the admin bridge
   key. Both halves are 32 raw bytes in base64url. Store the private half as
   the Worker secret `SHOP_P7_SIGNING_KEY` and give HSK AI the public half as
   `SHOP_P7_SHOP_PUBLIC_KEY`. Neither goes into source, chat or a pull request.
3. Set the Worker secret `SHOP_P7_PARENT_ORIGIN` to the exact HSK AI origin,
   https and without a trailing slash. HSK AI must hold the same value in
   `SHOP_P7_PARENT_ORIGIN`.
4. Before any Cron: the same schedule also runs planned customer Telegram
   notices when `SHOP_TELEGRAM_NOTICES_FROM` is set. Decide that first.
5. Turn on `parent.snapshot` in `RELEASE_FLAGS` and an hourly Cron. The product
   card in the admin shows when the last snapshot went and how it was answered.

A missing or damaged setting only stops the sending. To stop it on purpose,
turn the flag off.

References: [GitHub environment protection](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments),
[Cloudflare Worker Editor scope](https://developers.cloudflare.com/workers/authorization/workers/),
[Cloudflare Worker versions and deployments](https://developers.cloudflare.com/workers/versions-and-deployments/).

### First release from the closed API-provisioned Worker

Wrangler's strict upload refuses to take over a Worker last updated through
the Script API. The release helper pins the non-secret IDs of this Shop's
single original API-deployed maintenance deployment and version. There is
no configuration override for the pin. Keep the route, previews, credentials
and settings unchanged during the handoff. On the current reviewed
main, the workflow verifies the original Worker, its only Custom Domain,
closed HTTPS response, previews off, the sole API deployment at 100% on
version 1, exact Shop bindings and absence of secrets/Cron. It checks the
active deployment and closed domain again before moving traffic. A
different deployment always uses strict mode, including a rollback;
a mismatch in the pinned bootstrap state blocks the first release.
