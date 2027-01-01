# Independent catalog repair release candidate

This draft keeps migration 0105 and its complete history intact. It preserves the
last released China-commerce requirements: reviewed terms, seller proof and bank
proof. The new record format is compatible, but the separate relaxed-policy
release is expressly held. The owner-only approval/revocation, exact-document
verification and historical receipts remain unchanged. Existing incomplete
records are neither rewritten nor deemed eligible. No DB migration, production
flag, manifest variable, deployment or payment is changed by this draft.
The three independent switches in `checkout-policy-release.ts` default to false;
there is no Railway/Cloudflare configuration key that can turn them on accidentally.
Changing any switch requires a separate reviewed source release and owner consent.

Review this candidate if the catalog-operability repair must ship separately
from the China-commerce policy decision. It needs the normal exact-head CI,
OpenSpec production planning, verified complete D1 journal/manifest, and explicit
release approval. Do not use an out-of-band production release or rollback D1.
