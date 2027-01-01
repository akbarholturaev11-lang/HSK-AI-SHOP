# The China-commerce hold of 2027-01-01, and its end

PR #57 shipped the catalog repairs of PR #56 on their own and held the policy of
PR #55 back with three source switches in
`backend/src/quotes/checkout-policy-release.ts`: terms without a review, no
seller's document, no bank paper.

This release turns the three switches on. The owner's decision is in PLAN S01.03:
China orders go on the Shop's own terms, and papers are no condition. What is
missing is recorded as missing. Nothing may say that a review, a document or a
permission exists when it does not.

Unchanged: the catalog repairs, the owner's passkey, the exact name and account
check, expiry, the buyer's acceptance, the exact sum, refunds and the history.
No migration, no manifest change and no runtime setting belongs to this release.

To ask for a review or a paper again, set its switch to `false` in a reviewed
source release with the owner's consent. Records stay as they are; those that
lack what is asked for stop being eligible.
