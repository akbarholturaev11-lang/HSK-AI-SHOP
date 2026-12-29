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

A message leaves right after the write it is about (owner, 2026-12-29): the
price, a confirmed payment and the news of a parcel go to the buyer, and the
hourly turn repeats only what failed. It names what happened in the words of the
Inbox and has one button. For a buyer who signed in with Telegram the button
opens the Shop inside Telegram, already signed in; for anyone else it opens the
browser. Neither the order number, the price nor a name is in the message.

Notices are on by default for events since 2026-12-29, when the bot began to
promise the price in the chat. `SHOP_TELEGRAM_NOTICES_FROM` moves that moment
(full ISO timestamp, e.g. `2026-12-31T00:00:00.000Z`); the word `off` stops the
messages and nothing else. Older events are never sent. A confirmed Telegram
failure never marks Inbox read. An ambiguous network result is left unknown and
not blindly retried. To stop the bot, remove only the Shop webhook and retire
the Shop configuration; do not touch either parent credentials or Inbox records.

HSK AI names a Telegram account to the Shop by an alias, never by its number.
The bot asks HSK AI for it before it connects a buyer who signed in with
Telegram, so customer sign-in must be configured. While HSK AI does not answer,
nothing connects and the buyer's link stays good.

The owner is told through HSK AI's own bot, which already writes to the admins:
a new request, a price an agent prepared, a payment receipt, a cancellation, a
question, and an alert that waits. The Shop signs a short list with the key of
the catalog snapshot (`parent.snapshot`), HSK AI sends each line once. Nothing
to connect, and no buyer data in it.

References: [Telegram Bot API](https://core.telegram.org/bots/api),
[Telegram Mini Apps](https://core.telegram.org/bots/webapps),
[Shop production review](shop-production-release.md).
