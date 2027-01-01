// Source-level release switches. The owner opened China orders on the Shop's own
// terms, without papers, on 2027-01-01 (PLAN S01.03); the record still says what
// is missing. Setting one back to false asks for that review or paper again. No
// mutable runtime flag or automatic activation is provided.
export const CHECKOUT_POLICY_RELEASE = Object.freeze({
  unreviewedTerms: true,
  sellerDocumentOptional: true,
  bankDocumentOptional: true,
});
