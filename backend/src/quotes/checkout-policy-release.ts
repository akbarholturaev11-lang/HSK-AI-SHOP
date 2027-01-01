// Source-level release switches, intentionally false until the corresponding
// owner-approved business release passes CI. No mutable runtime flag or
// automatic activation is provided; migration 0105's record format remains.
export const CHECKOUT_POLICY_RELEASE = Object.freeze({
  unreviewedTerms: false,
  sellerDocumentOptional: false,
  bankDocumentOptional: false,
});
