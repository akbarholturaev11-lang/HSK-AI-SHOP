# Shop Telegram bot: validation and gated setup

The Shop Telegram bot is separate from the HSK AI learning bot and the
`@hskaishop` marketing channel. Chat pairing is only for notifications; it
never adds a login method, confirms payment, or submits an order.

## Review before activation

- This change can be tested with a fake network and isolated D1. It does not
  supply a real token, a webhook, a Cloudflare trigger, or customer evidence.
- Confirm task 2.7 ID-01–07 in both repositories on the same fixture version,
  include real devices, and keep unexplained identity results disabled.
- Confirm Shop-only bot identity with BotFather / Telegram Bot API `getMe`.
  Decide which owner-controlled test account may receive messages.
- Review migration 0079 and the production journal against the new manifest
  after backup/dry run. The production workflow is intentionally fail-closed
  until the reviewed pin matches; this patch does not apply the migration.
- Only after authorization, add **encrypted Worker secrets** on Cloudflare
  Workers & Pages → `hsk-ai-shop-api` → Settings → Variables and Secrets:
  `SHOP_TELEGRAM_BOT_TOKEN` (the distinct BotFather token) and
  `SHOP_TELEGRAM_WEBHOOK_SECRET` (a separate random 24–256-character string of
  letters, digits, underscore or hyphen). For this release path use a Secret
  binding for `SHOP_TELEGRAM_BOT_USERNAME` as well; set it to
  the username returned by `getMe`, without `@`. Do not paste secrets into
  chat, source code, shell history, GitHub PR or plaintext Worker config.
- Register the Shop bot webhook only after the reviewed Worker is deployed:
  Telegram Bot API `setWebhook`, exact URL
  `https://shop.hskai.app/api/v1/webhooks/telegram`, matching `secret_token`,
  with `message` and `callback_query` updates. Do not use the learning bot's
  webhook or discard queued updates without separate approval. Inspect
  `getWebhookInfo` for the exact Shop URL and delivery status.
- In the approved private owner session test /start in TJ/RU, actual visible
  reply and links, Settings → order notifications → Telegram pairing (including
  a Google-only code returning to the original shop browser), disable, and
  check one selected external notice plus independent unread Inbox. Operator
  audit still needs Telegram Mini App host launch, actual approved lifecycle
  operator entry points into guarded lifecycle producers, owner alerts, effective
  on-device delivery, and a reviewed trigger before claiming transaction notification
  readiness. Never make a real purchase/refund as part of this check.

The existing outbox records customer notice candidates atomically on actual
quote issuance/renewal, exact committed verified funds, confirmed purchase,
evidenced parcel dispatch or later tracked ETA, verified pickup readiness and
confirmed manual refund. It does not infer offer interest, owner alerts, an
order-level complete shipment from one parcel, or cash receipt from an
uploaded screenshot. The live operator routes do not invoke those guarded
domain procedures on this PR base; do not create new operator payment, refund
or cargo authority as a setup shortcut. External placement requires verified
Shop ownership and an eligible destination already verified by the time of
the business event.

The scheduled handler consumes the bounded outbox and drains customer
Telegram events only when a separately authorized trigger is configured and
`SHOP_TELEGRAM_NOTICES_FROM` is set as an encrypted Worker binding to the
approved UTC activation cutoff (full ISO timestamp, e.g.
`2026-12-31T00:00:00.000Z`). It never backfills older source events. Do not
configure the cutoff or trigger just to test a first `/start`. A Telegram confirmed
failure never marks Inbox read. An ambiguous network result is left unknown
and not blindly retried. To stop activity, remove only the Shop webhook and
its trigger and retire the Shop configuration; do not touch either parent
credentials or Inbox records.

References: [Telegram Bot API](https://core.telegram.org/bots/api),
[Telegram Mini Apps](https://core.telegram.org/bots/webapps),
[Shop production review](shop-production-release.md).
