import { z } from "zod";

export const SHARED_AUTH_CONTRACT_VERSION = "hsk-ai-shop-auth-contract/v2" as const;
export const SHARED_AUTH_FIXTURE_VERSION = "2026-12-27.v2" as const;

export const PINNED_OIDC_SCOPE = "openid" as const;
export const SHOP_SIGNIN_PURPOSE = "shop_customer_signin" as const;

export const ALLOWED_SIGNING_ALGORITHMS = ["ES256", "EdDSA"] as const;

export const FORBIDDEN_RESPONSE_CLAIMS = [
  "global_user_id",
  "learner_history",
  "learner_grades",
  "learner_pro",
  "payment_details",
  "order_numbers",
  "addresses",
  "provider_access_token",
  "provider_refresh_token",
  "role",
  "admin",
  "owner",
] as const;

export const REQUIRED_CALLBACK_HEADERS = {
  cacheControl: "no-store",
  referrerPolicy: "no-referrer",
} as const;

export const authMethodSchema = z.enum([
  "google",
  "telegram",
  "existing_session",
  "shop_telegram_fallback",
]);
export type AuthMethod = z.infer<typeof authMethodSchema>;

export const authPurposeSchema = z.enum([
  "shop_customer_signin",
  "learner_login",
  "account_link",
  "account_delete",
  "admin_session",
  "shop_bot_updates_pairing",
]);
export type AuthPurpose = z.infer<typeof authPurposeSchema>;

export const signingAlgorithmSchema = z.enum(["ES256", "EdDSA", "HS256", "RS256", "none"]);
export type SigningAlgorithm = z.infer<typeof signingAlgorithmSchema>;

export const authErrorCodeSchema = z.enum([
  "unsupported_issuer",
  "invalid_audience",
  "invalid_purpose",
  "invalid_scope",
  "invalid_callback",
  "pkce_mismatch",
  "nonce_mismatch",
  "state_expired",
  "state_replayed",
  "unsupported_algorithm",
  "unknown_signing_key",
  "browser_binding_mismatch",
  "revoked_epoch",
  "account_deleted",
  "owner_collision",
  "owner_mismatch",
  "acknowledgements_required",
  "updates_channel_not_auth",
  "forbidden_claim_present",
  "missing_subject",
  "token_expired",
  "clock_skew_exceeded",
]);
export type AuthErrorCode = z.infer<typeof authErrorCodeSchema>;

export const authOutcomeSchema = z.enum([
  "allow_reuse",
  "allow_create_shop_membership",
  "require_acknowledgements",
  "require_switch_confirmation",
  "deny",
]);
export type AuthOutcome = z.infer<typeof authOutcomeSchema>;

export const publicSigningKeySchema = z
  .object({
    kid: z.string().min(4).max(128),
    alg: z.enum(ALLOWED_SIGNING_ALGORITHMS),
    kty: z.enum(["EC", "OKP"]),
    crv: z.enum(["P-256", "Ed25519"]),
    use: z.literal("sig"),
    status: z.enum(["active", "retired"]),
  })
  .strict();
export type PublicSigningKey = z.infer<typeof publicSigningKeySchema>;

const httpsUrlSchema = z
  .string()
  .url()
  .refine((value) => value.startsWith("https://"), {
    message: "must use https://",
  });

export const pinnedIssuerConfigSchema = z
  .object({
    issuer: httpsUrlSchema,
    clientId: z.string().min(4).max(128),
    audience: z.string().min(4).max(128),
    tokenEndpoint: httpsUrlSchema,
    jwksUri: httpsUrlSchema,
    registeredCallbacks: z.array(httpsUrlSchema).min(1),
    allowedAlgorithms: z.array(z.enum(ALLOWED_SIGNING_ALGORITHMS)).min(1),
    activeKeys: z.array(publicSigningKeySchema).min(1),
    maxClockSkewSeconds: z.number().int().min(0).max(300),
    maxCodeAgeSeconds: z.number().int().min(30).max(600),
  })
  .strict();
export type PinnedIssuerConfig = z.infer<typeof pinnedIssuerConfigSchema>;

export const issuerAssertionSchema = z
  .object({
    iss: z.string().min(1),
    sub: z.string(),
    aud: z.string().min(1),
    azp: z.string().min(1),
    purpose: authPurposeSchema,
    scope: z.string().min(1),
    nonce: z.string().min(1),
    iat: z.number().int().positive(),
    exp: z.number().int().positive(),
    authTime: z.number().int().positive(),
    revocationEpoch: z.number().int().min(0),
    accountStatus: z.enum(["active", "deleted", "blocked"]),
    hasLearnerProfile: z.boolean(),
    verifiedMethod: authMethodSchema,
    verifiedTelegramSub: z.string().min(1).nullable(),
    kid: z.string().min(1),
    alg: signingAlgorithmSchema,
    extraClaims: z.array(z.string().min(1)).default([]),
  })
  .strict();
export type IssuerAssertion = z.infer<typeof issuerAssertionSchema>;

export const shopLocalBindingSchema = z
  .object({
    customerId: z.string().min(4).max(128),
    issuerSub: z.string().min(1).nullable(),
    verifiedTelegramSub: z.string().min(1).nullable(),
    status: z.enum(["active", "deleted", "revoked"]),
    minRevocationEpoch: z.number().int().min(0),
  })
  .strict();
export type ShopLocalBinding = z.infer<typeof shopLocalBindingSchema>;

export const unverifiedSignalsSchema = z
  .object({
    sharedEmailWithCustomerId: z.string().min(1).nullable(),
    sharedPhoneWithCustomerId: z.string().min(1).nullable(),
    sharedNumericIdWithCustomerId: z.string().min(1).nullable(),
  })
  .strict();
export type UnverifiedSignals = z.infer<typeof unverifiedSignalsSchema>;

export const shopCallbackContextSchema = z
  .object({
    callbackUri: z.string().min(1),
    initiatingBrowserId: z.string().min(4).max(128),
    callbackBrowserId: z.string().min(4).max(128),
    expectedNonce: z.string().min(1),
    pkceCodeChallenge: z.string().min(16),
    pkceVerifierDigest: z.string().min(16),
    stateExpired: z.boolean(),
    stateReplayed: z.boolean(),
    nowEpochSeconds: z.number().int().positive(),
    activeShopCustomerId: z.string().min(4).max(128).nullable(),
    explicitSwitchConfirmed: z.boolean(),
    acknowledgementsAccepted: z.boolean(),
    shopLocalBindings: z.array(shopLocalBindingSchema),
    unverifiedSignals: unverifiedSignalsSchema,
  })
  .strict();
export type ShopCallbackContext = z.infer<typeof shopCallbackContextSchema>;

export const expectedAuthResultSchema = z
  .object({
    accepted: z.boolean(),
    outcome: authOutcomeSchema,
    errorCode: authErrorCodeSchema.nullable(),
    resolvedShopCustomerId: z.string().min(4).max(128).nullable(),
    createsLearnerEnrollment: z.boolean(),
    exposesOtherOwnerData: z.boolean(),
    rotatesShopSession: z.boolean(),
    requiresFreshProof: z.boolean(),
  })
  .strict();
export type ExpectedAuthResult = z.infer<typeof expectedAuthResultSchema>;

export const fixtureScenarioCategorySchema = z.enum([
  "required_core_8",
  "compatibility_fail_closed",
]);
export type FixtureScenarioCategory = z.infer<typeof fixtureScenarioCategorySchema>;

export const sharedAuthFixtureCaseSchema = z
  .object({
    id: z.string().min(3).max(80),
    category: fixtureScenarioCategorySchema,
    title: z.string().min(4).max(160),
    description: z.string().min(10).max(600),
    assertion: issuerAssertionSchema,
    context: shopCallbackContextSchema,
    expected: expectedAuthResultSchema,
  })
  .strict();
export type SharedAuthFixtureCase = z.infer<typeof sharedAuthFixtureCaseSchema>;

export const sharedAuthFixtureSetSchema = z
  .object({
    contractVersion: z.literal(SHARED_AUTH_CONTRACT_VERSION),
    fixtureSetVersion: z.literal(SHARED_AUTH_FIXTURE_VERSION),
    frozenAt: z.string().datetime(),
    repositories: z.tuple([z.literal("HSK-AI-SHOP"), z.literal("HSK-AI-Bot")]),
    issuerConfig: pinnedIssuerConfigSchema,
    cases: z.array(sharedAuthFixtureCaseSchema).min(8),
  })
  .strict();
export type SharedAuthFixtureSet = z.infer<typeof sharedAuthFixtureSetSchema>;

export const REQUIRED_CORE_SCENARIO_IDS = [
  "returning_learner",
  "google_only",
  "telegram_only",
  "first_buyer",
  "deleted_owner",
  "collision",
  "two_browsers",
  "revoked_epoch",
] as const;

function deny(
  errorCode: AuthErrorCode,
  requiresFreshProof = false,
): ExpectedAuthResult {
  return {
    accepted: false,
    outcome: "deny",
    errorCode,
    resolvedShopCustomerId: null,
    createsLearnerEnrollment: false,
    exposesOtherOwnerData: false,
    rotatesShopSession: false,
    requiresFreshProof,
  };
}

/**
 * Verifies issuer, audience, purpose, scope, key handling, time bounds, and claim hygiene.
 * Both HSK AI (issuer) and Shop (RP) must agree on every check before coding adapters.
 */
export function verifyIssuerAndKeyCompatibility(
  config: PinnedIssuerConfig,
  assertion: IssuerAssertion,
  nowEpochSeconds: number,
): AuthErrorCode | null {
  if (assertion.purpose === "shop_bot_updates_pairing") {
    return "updates_channel_not_auth";
  }
  if (assertion.iss !== config.issuer) {
    return "unsupported_issuer";
  }
  if (assertion.aud !== config.audience || assertion.azp !== config.clientId) {
    return "invalid_audience";
  }
  if (assertion.purpose !== SHOP_SIGNIN_PURPOSE) {
    return "invalid_purpose";
  }
  if (assertion.scope !== PINNED_OIDC_SCOPE) {
    return "invalid_scope";
  }
  if (!assertion.sub || assertion.sub.trim().length === 0) {
    return "missing_subject";
  }

  // Legal v2026-12-17 permits a Shop-scoped alias only after explicit
  // verified Telegram sign-in. No linked alias from Google/continuity.
  if (assertion.verifiedMethod !== "telegram" && assertion.verifiedTelegramSub !== null) {
    return "forbidden_claim_present";
  }
  if (assertion.verifiedMethod === "telegram" && !/^[0-9a-f]{64}$/.test(assertion.verifiedTelegramSub ?? "")) {
    return "missing_subject";
  }

  const forbiddenSet = new Set<string>(FORBIDDEN_RESPONSE_CLAIMS);
  if (assertion.extraClaims.some((claim) => forbiddenSet.has(claim))) {
    return "forbidden_claim_present";
  }

  const allowedAlgSet = new Set<string>(config.allowedAlgorithms);
  if (!allowedAlgSet.has(assertion.alg)) {
    return "unsupported_algorithm";
  }

  const key = config.activeKeys.find(
    (entry) => entry.kid === assertion.kid && entry.alg === assertion.alg,
  );
  if (!key || key.status !== "active") {
    return "unknown_signing_key";
  }

  if (assertion.exp <= nowEpochSeconds) {
    return "token_expired";
  }
  if (assertion.iat > nowEpochSeconds + config.maxClockSkewSeconds) {
    return "clock_skew_exceeded";
  }

  return null;
}

/**
 * Verifies exact registered HTTPS callback URI, state freshness/single-use,
 * PKCE S256 binding, nonce, and initiating-browser continuity.
 */
export function verifyCallbackBinding(
  config: PinnedIssuerConfig,
  assertion: IssuerAssertion,
  context: ShopCallbackContext,
): AuthErrorCode | null {
  if (
    !context.callbackUri.startsWith("https://") ||
    !config.registeredCallbacks.includes(context.callbackUri)
  ) {
    return "invalid_callback";
  }
  if (context.stateReplayed) {
    return "state_replayed";
  }
  if (context.stateExpired) {
    return "state_expired";
  }
  if (context.initiatingBrowserId !== context.callbackBrowserId) {
    return "browser_binding_mismatch";
  }
  if (context.pkceCodeChallenge !== context.pkceVerifierDigest) {
    return "pkce_mismatch";
  }
  if (assertion.nonce !== context.expectedNonce) {
    return "nonce_mismatch";
  }
  return null;
}

/**
 * Deterministic shared-account exchange evaluator representing the agreed contract
 * between parent HSK AI (issuer) and HSK AI SHOP (relying party).
 */
export function evaluateSharedAuthExchange(
  config: PinnedIssuerConfig,
  assertion: IssuerAssertion,
  context: ShopCallbackContext,
): ExpectedAuthResult {
  const issuerError = verifyIssuerAndKeyCompatibility(
    config,
    assertion,
    context.nowEpochSeconds,
  );
  if (issuerError) {
    return deny(
      issuerError,
      issuerError === "token_expired" || issuerError === "updates_channel_not_auth",
    );
  }

  const callbackError = verifyCallbackBinding(config, assertion, context);
  if (callbackError) {
    return deny(
      callbackError,
      callbackError === "browser_binding_mismatch" ||
        callbackError === "state_expired" ||
        callbackError === "state_replayed",
    );
  }

  if (assertion.accountStatus === "deleted") {
    return deny("account_deleted", true);
  }
  if (assertion.accountStatus === "blocked") {
    return deny("revoked_epoch", true);
  }

  // Resolve ONLY via verified issuer subject or independently verified Telegram subject.
  // Never match or merge by unverified email, phone, display name, or numeric ID coincidence.
  const matchedBindings = context.shopLocalBindings.filter((binding) => {
    const matchesIssuerSub =
      binding.issuerSub !== null && binding.issuerSub === assertion.sub;
    const matchesTelegramSub =
      assertion.verifiedTelegramSub !== null &&
      binding.verifiedTelegramSub !== null &&
      binding.verifiedTelegramSub === assertion.verifiedTelegramSub;
    return matchesIssuerSub || matchesTelegramSub;
  });

  const distinctCustomerIds = new Set(matchedBindings.map((binding) => binding.customerId));
  if (distinctCustomerIds.size > 1) {
    return deny("owner_collision", true);
  }

  const matched = matchedBindings[0] ?? null;

  if (matched) {
    if (matched.status === "deleted") {
      return deny("account_deleted", true);
    }
    if (
      matched.status === "revoked" ||
      assertion.revocationEpoch < matched.minRevocationEpoch
    ) {
      return deny("revoked_epoch", true);
    }

    if (
      context.activeShopCustomerId !== null &&
      context.activeShopCustomerId !== matched.customerId &&
      !context.explicitSwitchConfirmed
    ) {
      return {
        accepted: false,
        outcome: "require_switch_confirmation",
        errorCode: "owner_mismatch",
        resolvedShopCustomerId: null,
        createsLearnerEnrollment: false,
        exposesOtherOwnerData: false,
        rotatesShopSession: false,
        requiresFreshProof: false,
      };
    }

    if (!context.acknowledgementsAccepted) {
      return {
        accepted: false,
        outcome: "require_acknowledgements",
        errorCode: "acknowledgements_required",
        resolvedShopCustomerId: matched.customerId,
        createsLearnerEnrollment: false,
        exposesOtherOwnerData: false,
        rotatesShopSession: false,
        requiresFreshProof: false,
      };
    }

    return {
      accepted: true,
      outcome: "allow_reuse",
      errorCode: null,
      resolvedShopCustomerId: matched.customerId,
      createsLearnerEnrollment: false,
      exposesOtherOwnerData: false,
      rotatesShopSession: true,
      requiresFreshProof: false,
    };
  }

  // No existing verified Shop binding: first-time Shop customer.
  // Note: context.unverifiedSignals (same email/phone/numericId) are intentionally ignored.
  if (
    context.activeShopCustomerId !== null &&
    !context.explicitSwitchConfirmed
  ) {
    return {
      accepted: false,
      outcome: "require_switch_confirmation",
      errorCode: "owner_mismatch",
      resolvedShopCustomerId: null,
      createsLearnerEnrollment: false,
      exposesOtherOwnerData: false,
      rotatesShopSession: false,
      requiresFreshProof: false,
    };
  }

  if (!context.acknowledgementsAccepted) {
    return {
      accepted: false,
      outcome: "require_acknowledgements",
      errorCode: "acknowledgements_required",
      resolvedShopCustomerId: null,
      createsLearnerEnrollment: false,
      exposesOtherOwnerData: false,
      rotatesShopSession: false,
      requiresFreshProof: false,
    };
  }

  return {
    accepted: true,
    outcome: "allow_create_shop_membership",
    errorCode: null,
    resolvedShopCustomerId: null,
    createsLearnerEnrollment: false,
    exposesOtherOwnerData: false,
    rotatesShopSession: true,
    requiresFreshProof: false,
  };
}
