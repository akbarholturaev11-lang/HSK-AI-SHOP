# Shop production release

This sequence implements PLAN S02.01a, S13.04a and S17.04a. The owner opened
the shop on 2026-12-28 and the release switch is on: a merge into `main`
releases it by itself after both gates pass. The steps below are how that was
set up and what to do when a release fails.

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
   `workers.dev`/previews must remain off. `RELEASE_FLAGS` turns on `catalog.laklak`, `catalog.china` (goods the Shop buys in China for the customer: an approximate price and a request, never a payment), `parent.snapshot`, `customer.signin` and `agent.mcp_oauth` (`docs/shop-mcp-owner-oauth.md`);
   parent SSO or other integrations do not activate through this workflow.
6. A smoke failure after deployment means the Worker might already be
   running the candidate. Disable the repository switch, inspect the exact
   version and logs, and use the approved S13.04a rollback if appropriate.
   Do not blindly roll back the database or replay financial effects. Keep
   payments/dispatch closed if evidence or recovered data are uncertain.

### Connections with HSK AI

There are three, and each is closed until all of its settings are valid. A
missing or damaged setting closes that connection only; the store keeps
working. Save every setting below as a Worker **secret**, public values too: a
plain variable set in the dashboard is dropped by the next deploy. Never put a
private key or a credential into source, chat or a pull request. Use a separate
Ed25519 pair for each connection. Keys marked "raw" are the 32 bytes in
base64url, 43 characters.

A pair can be made on the owner's computer; it prints the private and the
public half in both forms HSK AI and the Shop ask for:

```sh
node -e 'const k=require("crypto").generateKeyPairSync("ed25519"),j=k.privateKey.export({format:"jwk"});console.log("private raw:",j.d,"\npublic raw: ",j.x,"\n"+k.privateKey.export({type:"pkcs8",format:"pem"}))'
```

#### 1. Owner bridge (HSK AI admin panel opens the Shop, step 4.5)

| Shop secret | HSK AI setting |
|---|---|
| `PARENT_ADMIN_ORIGIN`: the exact https origin of the HSK AI admin panel | `ADMIN_PWA_PUBLIC_ORIGIN` |
| `PARENT_BRIDGE_PUBLIC_KEY`: public raw | `ADMIN_PWA_SHOP_BRIDGE_PRIVATE_KEY`: private raw |
| | `ADMIN_PWA_SHOP_API_ORIGIN=https://shop.hskai.app`, `ADMIN_PWA_SHOP_BRIDGE_ENABLED=true` |

The Shop answers only an owner it knows. On the owner's own computer, with the
owner's `users.id` from the HSK AI database (not the Telegram id) in place of `0`:

```sh
npm run -w backend operator:grant -- --print-sql --name "Эгаси" --parent-subject admin:0
```

The command connects to nothing. It prints the SQL to run once in the D1 console of
the production database, after a backup, and a link valid for 15 minutes. The link
adds the owner's passkey: open it on the owner's own device and share it with nobody.

A passkey is needed even with the bridge. Entry from HSK AI can look, but creating
products, saving photos and the margin rule, and anything about money ask for a
Shop sign-in with the passkey. For one more device, run the command again with
`--operator <id>` instead of `--name`.

To take the access back, set that operator's `status` to `disabled`.

#### 2. Customer sign-in (PLAN §3A)

| Shop secret | HSK AI setting |
|---|---|
| `SHOP_CUSTOMER_ISSUER`: the exact HSK AI https origin | `SHOP_CUSTOMER_ISSUER` |
| `SHOP_CUSTOMER_CLIENT_ID` | `SHOP_CUSTOMER_CLIENT_ID` |
| `SHOP_CUSTOMER_AUDIENCE` | `SHOP_CUSTOMER_AUDIENCE` |
| `SHOP_CUSTOMER_CLIENT_CREDENTIAL`: 32 to 256 random characters | `SHOP_CUSTOMER_CLIENT_CREDENTIAL` |
| `SHOP_CUSTOMER_SIGNING_KID`: any short id | `SHOP_CUSTOMER_SIGNING_KID` |
| `SHOP_CUSTOMER_SIGNING_PUBLIC_KEY`: public raw | `SHOP_CUSTOMER_SIGNING_KEY`: private PEM |
| | `SHOP_CUSTOMER_REDIRECTS=["https://shop.hskai.app/api/v1/auth/callback"]`, `SHOP_CUSTOMER_AUTH_ENABLED=true` |

The protected GitHub `production` environment may supply the six exact Shop
identity bindings as JSON secret `SHOP_CUSTOMER_CONNECTION_SECRETS`. The CI
release alone validates the binding allowlist and uploads it additively via
Wrangler `versions upload --secrets-file` with temporary owner-only permissions;
no secret values appear in source, arguments or logs. Other Worker secrets are
retained. This bundle cannot enable a release flag or the parent issuer.

Follow `docs/SHOP_SHARED_AUTH.md` in HSK AI first: its account backfill has a
dry run of its own. Google must know the callback
`<issuer>/oauth/google/callback`. The Shop switch `customer.signin` stays off
until the owner approves the terms and privacy texts in
`frontend/src/account/shop-customer/LegalDocument.tsx`; then set it to `true`
in `RELEASE_FLAGS`.

#### 3. Catalog snapshot (PLAN S12.04g)

| Shop secret | HSK AI setting |
|---|---|
| `SHOP_P7_PARENT_ORIGIN`: the exact HSK AI https origin | `SHOP_P7_PARENT_ORIGIN` |
| `SHOP_P7_SIGNING_KEY`: private raw | `SHOP_P7_SHOP_PUBLIC_KEY`: public raw |

1. The HSK AI version that knows `offers[].video` must be live. The older
   receiver refuses the whole catalog.
2. Review migrations `0095_product_videos.sql` and
   `0096_customer_guarded_writes.sql`, apply them in that order by step 4 above
   and replace the manifest pin once. The Shop code of this release needs both.
3. The same schedule repeats buyers' Telegram notices that failed
   ([rules](shop-telegram-readiness.md)). It also
   finishes account deletions that waited for an open order, return or refund;
   without a Cron those accounts stay restricted until the buyer asks again.
4. Add the two secrets and an hourly Cron. The switch `parent.snapshot` is
   already on and does nothing without them. The product card in the admin
   shows when the last snapshot went and how it was answered.

#### 4. Social posting (Zernio, panel plan task 4.3)

| Shop secret | Release flag |
|---|---|
| `SHOP_ZERNIO_API_KEY`: Zernio REST V2 API key (Worker secret, never in `vars`) | `marketing.posts` (stays off by default in `wrangler.production.jsonc`) |

1. Register and verify the owner's organic Instagram and/or Telegram accounts
   in `social_destinations` (strictly separate from the transactional Shop
   Telegram bot). Until at least one verified account is named, `post_save`
   refuses to queue posts.
2. Add `SHOP_ZERNIO_API_KEY` as a Worker secret and enable `"marketing.posts": true`
   in `RELEASE_FLAGS` only when ready to post.
3. The scheduled Worker turn drains only `marketing.publish_requested`
   deliveries (isolated from customer Telegram notices) and re-checks exact
   advertised price, stock, media rights, and automation pause immediately
   before every Zernio request. Out-of-stock or changed-price posts are held
   with zero Zernio calls.

To stop any of the connections on purpose, delete its key or turn its switch off.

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

## Short variant names

Migration `0101_variant_short_names.sql` goes to production before the code that
reads it: every public product page reads the new column. It adds one empty
column to `skus` and changes no row, and the code before it does not see it.
Apply it by step 4 above and replace the manifest pin, then merge.

## Paying buyers back

Migration `0100_money_owed_to_buyer.sql` goes to production before the code that
reads it: the owner's overview counts what is owed. It adds one table, six
triggers and an index, replaces one view and changes no row.

An order cancelled before the purchase is paid back only to the account its buyer
named. The Shop keeps no account number, only a keyed mark of it, so it needs one
Worker secret, set once by the owner: `SHOP_REFUND_DESTINATION_HMAC_KEY`, 64 hex
characters (`openssl rand -hex 32`). Until it is set the buyer cannot name an
account and the panel's «Пул қайтариш» says so. Do not change it while a refund is
open: marks made with the old key no longer match and the buyer must name the
account again.
