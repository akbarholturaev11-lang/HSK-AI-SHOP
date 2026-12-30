# Kantent new-product feed

`GET /api/v1/catalog/publication-feed?after=0` returns at most 20 currently public educational product publication events, with a numeric cursor and `more`. The only product fields are public ID, slug, Russian and Tajik titles. There are no offers, supplier data, customer records, owner credentials, images, or write operations. Use the cursor exactly as returned; do not infer it from page length.

Migration 0102 backfills current public products and records status transitions in the same SQL transaction as publication. Price edits, title edits, offer publication alone (unless it publishes the actual product), private drafts and custom products do not independently trigger a task. A previously published product removed from the public catalog is filtered out; republishing creates another feed event. Kantent deduplicates all events by immutable product ID, so it never creates a second video-production task for a republished product.

The feed is intentionally read-only and asynchronous: SHOP publication never waits on Kantent, Railway, or Zernio. The consumer uses its existing daily scheduler. Deploy migration and endpoint before enabling the consumer. Do not change existing production records for testing.
