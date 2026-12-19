// Step 7.1: Shared HSK AI account contract & cross-repo synthetic fixtures.
import { describe, expect, it } from "vitest";
import fixturesJson from "../src/auth/fixtures.v1.json";
import {
  ALLOWED_SIGNING_ALGORITHMS,
  FORBIDDEN_RESPONSE_CLAIMS,
  PINNED_OIDC_SCOPE,
  REQUIRED_CALLBACK_HEADERS,
  REQUIRED_CORE_SCENARIO_IDS,
  SHARED_AUTH_CONTRACT_VERSION,
  SHARED_AUTH_FIXTURES_V1,
  SHARED_AUTH_FIXTURE_VERSION,
  SHOP_SIGNIN_PURPOSE,
  SYNTHETIC_ISSUER_CONFIG,
  evaluateSharedAuthExchange,
  sharedAuthFixtureSetSchema,
  verifyCallbackBinding,
  verifyIssuerAndKeyCompatibility,
  type AuthPurpose,
  type IssuerAssertion,
  type ShopCallbackContext,
} from "../src/auth/index";

describe("7.1 frozen cross-repo fixture set", () => {
  it("validates the versioned fixture set schema and covers both repositories", () => {
    const parsed = sharedAuthFixtureSetSchema.safeParse(SHARED_AUTH_FIXTURES_V1);
    expect(parsed.success).toBe(true);
    expect(SHARED_AUTH_FIXTURES_V1.contractVersion).toBe(SHARED_AUTH_CONTRACT_VERSION);
    expect(SHARED_AUTH_FIXTURES_V1.fixtureSetVersion).toBe(SHARED_AUTH_FIXTURE_VERSION);
    expect(SHARED_AUTH_FIXTURES_V1.repositories).toEqual(["HSK-AI-SHOP", "HSK-AI-Bot"]);
  });

  it("matches the frozen JSON snapshot structurally for Python HSK-AI-Bot parity", () => {
    const validated = sharedAuthFixtureSetSchema.parse(fixturesJson);
    expect(validated).toEqual(SHARED_AUTH_FIXTURES_V1);
  });

  it("contains every required synthetic scenario ID with unique IDs", () => {
    const ids = SHARED_AUTH_FIXTURES_V1.cases.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const requiredId of REQUIRED_CORE_SCENARIO_IDS) {
      expect(ids).toContain(requiredId);
    }
  });

  it("uses synthetic *.example origins and exposes no live secrets or private keys", () => {
    const serialized = JSON.stringify(SHARED_AUTH_FIXTURES_V1);
    expect(SHARED_AUTH_FIXTURES_V1.issuerConfig.issuer).toMatch(/\.example$/);
    expect(serialized).not.toContain("PRIVATE KEY");
    expect(serialized).not.toContain("provider_access_token");
    expect(REQUIRED_CALLBACK_HEADERS).toEqual({
      cacheControl: "no-store",
      referrerPolicy: "no-referrer",
    });
  });
});

describe("7.1 fixture agreement between HSK AI parent and Shop RP", () => {
  for (const fixture of SHARED_AUTH_FIXTURES_V1.cases) {
    it(`agrees on outcome and error for [${fixture.id}]`, () => {
      const actual = evaluateSharedAuthExchange(
        SHARED_AUTH_FIXTURES_V1.issuerConfig,
        fixture.assertion,
        fixture.context,
      );
      expect(actual).toEqual(fixture.expected);

      // Global invariants across every scenario
      expect(actual.createsLearnerEnrollment).toBe(false);
      expect(actual.exposesOtherOwnerData).toBe(false);
      if (!actual.accepted) {
        expect(actual.rotatesShopSession).toBe(false);
      }
    });
  }
});

describe("7.1 fail-closed issuer, callback, key, and owner compatibility checks", () => {
  const validCase = SHARED_AUTH_FIXTURES_V1.cases.find((c) => c.id === "returning_learner");
  if (!validCase) {
    throw new Error("missing returning_learner fixture");
  }
  const baseAssertion: IssuerAssertion = validCase.assertion;
  const baseContext: ShopCallbackContext = validCase.context;

  it("rejects every non-Shop purpose and wrong audience/azp/scope", () => {
    const disallowedPurposes: AuthPurpose[] = [
      "learner_login",
      "account_link",
      "account_delete",
      "admin_session",
    ];
    for (const purpose of disallowedPurposes) {
      expect(
        verifyIssuerAndKeyCompatibility(
          SYNTHETIC_ISSUER_CONFIG,
          { ...baseAssertion, purpose },
          baseContext.nowEpochSeconds,
        ),
      ).toBe("invalid_purpose");
    }

    expect(
      verifyIssuerAndKeyCompatibility(
        SYNTHETIC_ISSUER_CONFIG,
        { ...baseAssertion, purpose: "shop_bot_updates_pairing" },
        baseContext.nowEpochSeconds,
      ),
    ).toBe("updates_channel_not_auth");

    expect(
      verifyIssuerAndKeyCompatibility(
        SYNTHETIC_ISSUER_CONFIG,
        { ...baseAssertion, aud: "hsk-ai-admin" },
        baseContext.nowEpochSeconds,
      ),
    ).toBe("invalid_audience");

    expect(
      verifyIssuerAndKeyCompatibility(
        SYNTHETIC_ISSUER_CONFIG,
        { ...baseAssertion, azp: "some-other-client" },
        baseContext.nowEpochSeconds,
      ),
    ).toBe("invalid_audience");

    expect(
      verifyIssuerAndKeyCompatibility(
        SYNTHETIC_ISSUER_CONFIG,
        { ...baseAssertion, scope: "openid profile email" },
        baseContext.nowEpochSeconds,
      ),
    ).toBe("invalid_scope");

    expect(PINNED_OIDC_SCOPE).toBe("openid");
    expect(SHOP_SIGNIN_PURPOSE).toBe("shop_customer_signin");
  });

  it("rejects unsupported algorithms, unknown kids, expired tokens, and future clock skew", () => {
    expect(ALLOWED_SIGNING_ALGORITHMS).toEqual(["ES256", "EdDSA"]);

    for (const badAlg of ["HS256", "RS256", "none"] as const) {
      expect(
        verifyIssuerAndKeyCompatibility(
          SYNTHETIC_ISSUER_CONFIG,
          { ...baseAssertion, alg: badAlg },
          baseContext.nowEpochSeconds,
        ),
      ).toBe("unsupported_algorithm");
    }

    expect(
      verifyIssuerAndKeyCompatibility(
        SYNTHETIC_ISSUER_CONFIG,
        { ...baseAssertion, kid: "kid_unknown_999" },
        baseContext.nowEpochSeconds,
      ),
    ).toBe("unknown_signing_key");

    expect(
      verifyIssuerAndKeyCompatibility(
        SYNTHETIC_ISSUER_CONFIG,
        { ...baseAssertion, exp: baseContext.nowEpochSeconds },
        baseContext.nowEpochSeconds,
      ),
    ).toBe("token_expired");

    expect(
      verifyIssuerAndKeyCompatibility(
        SYNTHETIC_ISSUER_CONFIG,
        {
          ...baseAssertion,
          iat: baseContext.nowEpochSeconds + SYNTHETIC_ISSUER_CONFIG.maxClockSkewSeconds + 1,
        },
        baseContext.nowEpochSeconds,
      ),
    ).toBe("clock_skew_exceeded");
  });

  it("rejects forbidden claims such as global_user_id, learner_pro, or admin roles", () => {
    for (const forbidden of FORBIDDEN_RESPONSE_CLAIMS) {
      expect(
        verifyIssuerAndKeyCompatibility(
          SYNTHETIC_ISSUER_CONFIG,
          { ...baseAssertion, extraClaims: [forbidden] },
          baseContext.nowEpochSeconds,
        ),
      ).toBe("forbidden_claim_present");
    }
  });

  it("rejects non-HTTPS callbacks, PKCE/nonce mismatch, expired or replayed state", () => {
    expect(
      verifyCallbackBinding(SYNTHETIC_ISSUER_CONFIG, baseAssertion, {
        ...baseContext,
        callbackUri: "http://shop.hskai.example/api/v1/auth/callback",
      }),
    ).toBe("invalid_callback");

    expect(
      verifyCallbackBinding(SYNTHETIC_ISSUER_CONFIG, baseAssertion, {
        ...baseContext,
        pkceVerifierDigest: "pkce_s256_wrong_digest_000",
      }),
    ).toBe("pkce_mismatch");

    expect(
      verifyCallbackBinding(SYNTHETIC_ISSUER_CONFIG, baseAssertion, {
        ...baseContext,
        expectedNonce: "nonce_different_000",
      }),
    ).toBe("nonce_mismatch");

    expect(
      verifyCallbackBinding(SYNTHETIC_ISSUER_CONFIG, baseAssertion, {
        ...baseContext,
        stateExpired: true,
      }),
    ).toBe("state_expired");

    expect(
      verifyCallbackBinding(SYNTHETIC_ISSUER_CONFIG, baseAssertion, {
        ...baseContext,
        stateReplayed: true,
      }),
    ).toBe("state_replayed");
  });

  it("requires acknowledgements before first protected Shop use and permits explicit owner switch", () => {
    const firstBuyer = SHARED_AUTH_FIXTURES_V1.cases.find((c) => c.id === "first_buyer");
    if (!firstBuyer) throw new Error("missing first_buyer");

    const needsAck = evaluateSharedAuthExchange(
      SYNTHETIC_ISSUER_CONFIG,
      firstBuyer.assertion,
      { ...firstBuyer.context, acknowledgementsAccepted: false },
    );
    expect(needsAck).toEqual({
      accepted: false,
      outcome: "require_acknowledgements",
      errorCode: "acknowledgements_required",
      resolvedShopCustomerId: null,
      createsLearnerEnrollment: false,
      exposesOtherOwnerData: false,
      rotatesShopSession: false,
      requiresFreshProof: false,
    });

    const switchCase = SHARED_AUTH_FIXTURES_V1.cases.find(
      (c) => c.id === "ambiguous_owner_switch",
    );
    if (!switchCase) throw new Error("missing ambiguous_owner_switch");

    const confirmedSwitch = evaluateSharedAuthExchange(
      SYNTHETIC_ISSUER_CONFIG,
      switchCase.assertion,
      { ...switchCase.context, explicitSwitchConfirmed: true },
    );
    expect(confirmedSwitch.accepted).toBe(true);
    expect(confirmedSwitch.outcome).toBe("allow_reuse");
    expect(confirmedSwitch.resolvedShopCustomerId).toBe("cust_shop_002");
    expect(confirmedSwitch.rotatesShopSession).toBe(true);
  });
});
