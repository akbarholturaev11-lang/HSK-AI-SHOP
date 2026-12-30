// Step 16.2: A07.3 bilingual creative versions (TJ/RU), reusable product media,
// authorized Instagram/Telegram destinations (separate from transactional bot),
// and voluntary organic sharing safeguards (S12.01a, S12.01b, S12.02b, S17.03g).
import type { Principal } from "../auth/policy";

export type SocialPlatform = "instagram" | "telegram" | "future_approved";
export type SocialProvider = "zernio" | "telegram_channel" | "instagram_graph";
export type DestinationCapabilityState = "UNVERIFIED" | "VERIFIED" | "PAUSED" | "REVOKED";
export type MaterialLocale = "tg" | "ru";
export type MaterialState = "DRAFT" | "READY" | "BLOCKED" | "PUBLISHED" | "ARCHIVED";
export type MaterialBlockerCode =
  | "missing_media_rights"
  | "unapproved_destination"
  | "missing_share_consent"
  | "personalized_share_identifier"
  | "invalid_public_link";

// Initial authorized organic handles (S12.01a). Future channels require separate approval.
export const INITIAL_AUTHORIZED_HANDLES: Readonly<Record<"instagram" | "telegram", string>> = {
  instagram: "@hskai.shop",
  telegram: "@hskaishop",
};

// Patterns that indicate a transactional bot handle/ref rather than an organic marketing channel.
const TRANSACTIONAL_BOT_RE = /(?:^|[_-])(bot|notify|alerts|orders|checkout|transactional)(?:$|[_-])/i;

// Patterns that indicate personalized identifiers forbidden in voluntary organic shares (S17.03g).
const PERSONALIZED_ID_PATTERNS: readonly RegExp[] = [
  /[?&](?:user_id|customer_id|account_id|tg_id|telegram_id|ref|referral|uid|cid|token|claim|coupon)=/i,
  /\b(?:usr|cust|acct|ord)_[a-z0-9]{6,}\b/i,
  /\b(?:\+992|992)\s?\d{9}\b/,
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
];

const CREATIVE_KEY_RE = /^[a-z0-9][a-z0-9_-]{2,63}$/;

export interface DestinationFormatContract {
  readonly maxCaptionChars: number;
  readonly allowedAspectRatios: readonly string[];
  readonly supportedMetrics: readonly string[];
}

export interface SocialDestinationRow {
  readonly id: string;
  readonly platform: SocialPlatform;
  readonly provider: SocialProvider;
  readonly handle: string;
  readonly external_account_ref: string;
  readonly channel_role: "organic_marketing";
  readonly enabled: number;
  readonly capability_state: DestinationCapabilityState;
  readonly format_contract: string;
  readonly verified_at: string | null;
  readonly revision: number;
  readonly created_by: string;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface SocialDestinationView {
  readonly id: string;
  readonly platform: SocialPlatform;
  readonly provider: SocialProvider;
  readonly handle: string;
  readonly externalAccountRef: string;
  readonly channelRole: "organic_marketing";
  readonly enabled: boolean;
  readonly capabilityState: DestinationCapabilityState;
  readonly formatContract: DestinationFormatContract;
  readonly verifiedAt: string | null;
  readonly revision: number;
}

export interface MaterialProductBinding {
  readonly productId: string;
  readonly skuId?: string | null;
  readonly offerId?: string | null;
}

export interface MarketingMaterialRow {
  readonly id: string;
  readonly creative_key: string;
  readonly version: number;
  readonly locale: MaterialLocale;
  readonly headline: string;
  readonly body_copy: string;
  readonly media_refs: string;
  readonly public_link_id: string | null;
  readonly destination_id: string | null;
  readonly is_voluntary_share: number;
  readonly includes_customer_story: number;
  readonly share_consent_evidence_ref: string | null;
  readonly rights_evidence_ref: string | null;
  readonly state: MaterialState;
  readonly blocker_code: MaterialBlockerCode | null;
  readonly revision: number;
  readonly shop_private_draft?: number;
  readonly created_by: string;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface MarketingMaterialView {
  readonly id: string;
  readonly creativeKey: string;
  readonly version: number;
  readonly locale: MaterialLocale;
  readonly headline: string;
  readonly bodyCopy: string;
  readonly mediaRefs: readonly string[];
  readonly publicLinkId: string | null;
  readonly destinationId: string | null;
  readonly isVoluntaryShare: boolean;
  readonly includesCustomerStory: boolean;
  readonly shareConsentEvidenceRef: string | null;
  readonly rightsEvidenceRef: string | null;
  readonly state: MaterialState;
  readonly blockerCode: MaterialBlockerCode | null;
  readonly revision: number;
  readonly products: readonly MaterialProductBinding[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface RegisterDestinationInput {
  readonly platform: SocialPlatform;
  readonly provider: SocialProvider;
  readonly handle: string;
  readonly externalAccountRef: string;
  readonly transactionalBotRef?: string | null;
  readonly enabled?: boolean;
  readonly capabilityState?: DestinationCapabilityState;
  readonly formatContract?: DestinationFormatContract;
  readonly verifiedAt?: string | null;
  readonly now?: Date;
}

export interface CreateMaterialInput {
  readonly creativeKey: string;
  readonly version?: number;
  readonly locale: MaterialLocale;
  readonly headline: string;
  readonly bodyCopy: string;
  readonly mediaRefs: readonly string[];
  readonly products: readonly MaterialProductBinding[];
  readonly publicLinkId?: string | null;
  readonly destinationId?: string | null;
  readonly isVoluntaryShare?: boolean;
  readonly includesCustomerStory?: boolean;
  readonly shareConsentEvidenceRef?: string | null;
  readonly rightsEvidenceRef?: string | null;
  readonly now?: Date;
}

export type RegisterDestinationResult =
  | { readonly outcome: "created"; readonly destination: SocialDestinationView }
  | {
      readonly outcome: "forbidden" | "invalid_request" | "transactional_bot_collision" | "duplicate";
      readonly error: string;
    };

export interface UpdateDestinationInput {
  readonly destinationId: string;
  readonly expectedRevision: number;
  readonly enabled?: boolean;
  readonly capabilityState?: DestinationCapabilityState;
  readonly now?: Date;
}

export type UpdateDestinationResult =
  | { readonly outcome: "updated"; readonly destination: SocialDestinationView }
  | { readonly outcome: "forbidden" | "not_found" | "conflict" | "invalid_request"; readonly error: string };

export type CreateMaterialResult =
  | { readonly outcome: "created"; readonly material: MarketingMaterialView }
  | { readonly outcome: "forbidden" | "invalid_request" | "duplicate" | "not_found"; readonly error: string };

export type UpdateMaterialResult =
  | { readonly outcome: "updated"; readonly material: MarketingMaterialView }
  | {
      readonly outcome: "forbidden" | "not_found" | "conflict" | "immutable_published" | "invalid_request";
      readonly error: string;
    };

function newId(prefix: "dst" | "mat"): string {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 22)}`;
}

function iso(d?: Date): string {
  return (d ?? new Date()).toISOString();
}

export function isTransactionalBotIdentity(
  handle: string,
  externalAccountRef: string,
  knownTransactionalBotRef?: string | null,
): boolean {
  const h = handle.trim().toLowerCase();
  const ref = externalAccountRef.trim().toLowerCase();
  if (knownTransactionalBotRef) {
    const known = knownTransactionalBotRef.trim().toLowerCase();
    if (known.length > 0 && (h === known || ref === known || h.replace(/^@/, "") === known.replace(/^@/, ""))) {
      return true;
    }
  }
  if (h.endsWith("bot") || ref.endsWith("bot")) return true;
  if (TRANSACTIONAL_BOT_RE.test(h) || TRANSACTIONAL_BOT_RE.test(ref)) return true;
  return false;
}

export function containsPersonalizedIdentifier(text: string): boolean {
  return PERSONALIZED_ID_PATTERNS.some((re) => re.test(text));
}

function defaultFormatContract(platform: SocialPlatform): DestinationFormatContract {
  if (platform === "instagram") {
    return {
      maxCaptionChars: 2200,
      allowedAspectRatios: ["1:1", "4:5"],
      supportedMetrics: ["views", "likes", "saves", "tracked_visits"],
    };
  }
  return {
    maxCaptionChars: 1024,
    allowedAspectRatios: ["1:1", "16:9"],
    supportedMetrics: ["views", "forwards", "tracked_visits"],
  };
}

function toDestinationView(row: SocialDestinationRow): SocialDestinationView {
  let contract = defaultFormatContract(row.platform);
  try {
    contract = JSON.parse(row.format_contract) as DestinationFormatContract;
  } catch {
    // Keep default contract
  }
  return {
    id: row.id,
    platform: row.platform,
    provider: row.provider,
    handle: row.handle,
    externalAccountRef: row.external_account_ref,
    channelRole: row.channel_role,
    enabled: row.enabled === 1,
    capabilityState: row.capability_state,
    formatContract: contract,
    verifiedAt: row.verified_at,
    revision: row.revision,
  };
}

async function toMaterialView(db: D1Database, row: MarketingMaterialRow): Promise<MarketingMaterialView> {
  const bindings = await db
    .prepare("SELECT product_id, sku_id, offer_id FROM material_products WHERE material_id = ? ORDER BY product_id ASC")
    .bind(row.id)
    .all<{ product_id: string; sku_id: string | null; offer_id: string | null }>();
  let mediaRefs: string[];
  try {
    mediaRefs = JSON.parse(row.media_refs) as string[];
  } catch {
    mediaRefs = [];
  }
  return {
    id: row.id,
    creativeKey: row.creative_key,
    version: row.version,
    locale: row.locale,
    headline: row.headline,
    bodyCopy: row.body_copy,
    mediaRefs,
    publicLinkId: row.public_link_id,
    destinationId: row.destination_id,
    isVoluntaryShare: row.is_voluntary_share === 1,
    includesCustomerStory: row.includes_customer_story === 1,
    shareConsentEvidenceRef: row.share_consent_evidence_ref,
    rightsEvidenceRef: row.rights_evidence_ref,
    state: row.state,
    blockerCode: row.blocker_code,
    revision: row.revision,
    products: bindings.results.map((b) => ({
      productId: b.product_id,
      skuId: b.sku_id,
      offerId: b.offer_id,
    })),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function registerSocialDestination(
  db: D1Database,
  principal: Principal,
  input: RegisterDestinationInput,
): Promise<RegisterDestinationResult> {
  if (principal.kind !== "owner") {
    return { outcome: "forbidden", error: "only owner may manage organic social destinations" };
  }

  const handle = input.handle.trim();
  const extRef = input.externalAccountRef.trim();
  if (handle.length < 2 || extRef.length < 2) {
    return { outcome: "invalid_request", error: "handle and externalAccountRef are required" };
  }

  // Enforce strict channel separation from transactional bot (16.2 / S12.01a).
  if (isTransactionalBotIdentity(handle, extRef, input.transactionalBotRef)) {
    return {
      outcome: "transactional_bot_collision",
      error: "organic marketing destination must be strictly separate from the transactional bot",
    };
  }

  const existing = await db
    .prepare("SELECT id FROM social_destinations WHERE provider = ? AND external_account_ref = ?")
    .bind(input.provider, extRef)
    .first<{ id: string }>();
  if (existing) {
    return { outcome: "duplicate", error: "destination already registered" };
  }

  const id = newId("dst");
  const nowStr = iso(input.now);
  const actor = `${principal.kind}:${principal.ref}`;
  const capabilityState: DestinationCapabilityState = input.capabilityState ?? "UNVERIFIED";
  // A destination can only be enabled when its account access is VERIFIED (S12.01a).
  const enabled = input.enabled === true && capabilityState === "VERIFIED" ? 1 : 0;
  const contract = input.formatContract ?? defaultFormatContract(input.platform);

  await db
    .prepare(
      `INSERT INTO social_destinations (
        id, platform, provider, handle, external_account_ref, channel_role,
        enabled, capability_state, format_contract, verified_at,
        revision, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'organic_marketing', ?, ?, ?, ?, 1, ?, ?, ?)`,
    )
    .bind(
      id,
      input.platform,
      input.provider,
      handle,
      extRef,
      enabled,
      capabilityState,
      JSON.stringify(contract),
      capabilityState === "VERIFIED" ? (input.verifiedAt ?? nowStr) : null,
      actor,
      nowStr,
      nowStr,
    )
    .run();

  const row = await db
    .prepare("SELECT * FROM social_destinations WHERE id = ?")
    .bind(id)
    .first<SocialDestinationRow>();
  if (!row) return { outcome: "invalid_request", error: "failed to read created destination" };
  return { outcome: "created", destination: toDestinationView(row) };
}

export async function updateSocialDestination(
  db: D1Database,
  principal: Principal,
  input: UpdateDestinationInput,
): Promise<UpdateDestinationResult> {
  if (principal.kind !== "owner") {
    return { outcome: "forbidden", error: "only owner may update organic social destinations" };
  }
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1) {
    return { outcome: "invalid_request", error: "expectedRevision must be a positive integer" };
  }
  if (input.enabled === undefined && input.capabilityState === undefined) {
    return { outcome: "invalid_request", error: "at least one destination change is required" };
  }

  const current = await db
    .prepare("SELECT * FROM social_destinations WHERE id = ?")
    .bind(input.destinationId)
    .first<SocialDestinationRow>();
  if (!current) return { outcome: "not_found", error: "destination not found" };
  if (current.revision !== input.expectedRevision) {
    return { outcome: "conflict", error: "destination revision conflict" };
  }

  const nextState: DestinationCapabilityState = input.capabilityState ?? current.capability_state;
  let nextEnabled = input.enabled !== undefined ? (input.enabled ? 1 : 0) : current.enabled;
  if (nextState !== "VERIFIED") {
    if (input.enabled === true) {
      return { outcome: "invalid_request", error: "only VERIFIED destinations may be enabled" };
    }
    nextEnabled = 0;
  }

  const nowStr = iso(input.now);
  const nextVerifiedAt =
    nextState === "VERIFIED" ? (current.verified_at ?? nowStr) : current.verified_at;

  const res = await db
    .prepare(
      `UPDATE social_destinations
       SET enabled = ?, capability_state = ?, verified_at = ?, revision = ?, updated_at = ?
       WHERE id = ? AND revision = ?`,
    )
    .bind(nextEnabled, nextState, nextVerifiedAt, current.revision + 1, nowStr, current.id, current.revision)
    .run();
  if (res.meta.changes !== 1) {
    return { outcome: "conflict", error: "destination revision conflict" };
  }

  const updated = await db
    .prepare("SELECT * FROM social_destinations WHERE id = ?")
    .bind(current.id)
    .first<SocialDestinationRow>();
  if (!updated) return { outcome: "not_found", error: "destination missing after update" };
  return { outcome: "updated", destination: toDestinationView(updated) };
}

async function evaluateDraftBlockers(
  db: D1Database,
  params: {
    readonly headline: string;
    readonly bodyCopy: string;
    readonly mediaRefs: readonly string[];
    readonly publicLinkId: string | null;
    readonly destinationId: string | null;
    readonly isVoluntaryShare: boolean;
    readonly includesCustomerStory: boolean;
    readonly shareConsentEvidenceRef: string | null;
  },
): Promise<{ readonly state: "READY" | "BLOCKED"; readonly blockerCode: MaterialBlockerCode | null }> {
  // 1. Voluntary share must NEVER contain personalized identifiers (S17.03g).
  if (params.isVoluntaryShare) {
    if (containsPersonalizedIdentifier(params.headline) || containsPersonalizedIdentifier(params.bodyCopy)) {
      return { state: "BLOCKED", blockerCode: "personalized_share_identifier" };
    }
    if (params.includesCustomerStory && !params.shareConsentEvidenceRef) {
      return { state: "BLOCKED", blockerCode: "missing_share_consent" };
    }
  }

  // 2. Reusable product media must have verified usage rights and APPROVED status.
  if (params.mediaRefs.length > 0) {
    const placeholders = params.mediaRefs.map(() => "?").join(", ");
    const rows = await db
      .prepare(`SELECT id, rights_state, status FROM sku_media WHERE id IN (${placeholders})`)
      .bind(...params.mediaRefs)
      .all<{ id: string; rights_state: string; status: string }>();
    if (rows.results.length !== params.mediaRefs.length) {
      return { state: "BLOCKED", blockerCode: "missing_media_rights" };
    }
    const allEligible = rows.results.every(
      (m) =>
        m.status === "APPROVED" &&
        (m.rights_state === "VERIFIED_OWNED" || m.rights_state === "VERIFIED_SUPPLIER_LICENSE"),
    );
    if (!allEligible) {
      return { state: "BLOCKED", blockerCode: "missing_media_rights" };
    }
  }

  // 3. Tracked public link (if attached) must exist and be ACTIVE.
  if (params.publicLinkId) {
    const link = await db
      .prepare("SELECT id, state FROM public_links WHERE id = ?")
      .bind(params.publicLinkId)
      .first<{ id: string; state: string }>();
    if (!link || link.state !== "ACTIVE") {
      return { state: "BLOCKED", blockerCode: "invalid_public_link" };
    }
  }

  // 4. Target destination (if attached) must be VERIFIED and enabled (S12.01a/b).
  if (params.destinationId) {
    const dest = await db
      .prepare("SELECT id, enabled, capability_state FROM social_destinations WHERE id = ?")
      .bind(params.destinationId)
      .first<{ id: string; enabled: number; capability_state: DestinationCapabilityState }>();
    if (!dest || dest.enabled !== 1 || dest.capability_state !== "VERIFIED") {
      return { state: "BLOCKED", blockerCode: "unapproved_destination" };
    }
  }

  return { state: "READY", blockerCode: null };
}

export async function createMarketingMaterial(
  db: D1Database,
  principal: Principal,
  input: CreateMaterialInput,
): Promise<CreateMaterialResult> {
  if (principal.kind !== "owner" && principal.kind !== "agent") {
    return { outcome: "forbidden", error: "only owner or scoped agent may prepare marketing drafts" };
  }

  const key = input.creativeKey.trim().toLowerCase();
  if (!CREATIVE_KEY_RE.test(key)) {
    return { outcome: "invalid_request", error: "creativeKey must match ^[a-z0-9][a-z0-9_-]{2,63}$" };
  }
  if (input.locale !== "tg" && input.locale !== "ru") {
    return { outcome: "invalid_request", error: "locale must be tg or ru" };
  }
  const headline = input.headline.trim();
  const bodyCopy = input.bodyCopy.trim();
  if (headline.length === 0 || bodyCopy.length === 0) {
    return { outcome: "invalid_request", error: "headline and bodyCopy are required" };
  }
  if (input.products.length === 0) {
    return { outcome: "invalid_request", error: "at least one canonical product binding is required" };
  }

  const version = input.version ?? 1;
  const dup = await db
    .prepare("SELECT id FROM marketing_materials WHERE creative_key = ? AND version = ? AND locale = ?")
    .bind(key, version, input.locale)
    .first<{ id: string }>();
  if (dup) return { outcome: "duplicate", error: "creative version for this locale already exists" };

  // Validate product / SKU / offer association integrity without duplicating catalog data.
  for (const binding of input.products) {
    const prod = await db
      .prepare("SELECT id FROM products WHERE id = ?")
      .bind(binding.productId)
      .first<{ id: string }>();
    if (!prod) return { outcome: "not_found", error: `product ${binding.productId} not found` };

    if (binding.skuId) {
      const sku = await db
        .prepare("SELECT id, product_id FROM skus WHERE id = ?")
        .bind(binding.skuId)
        .first<{ id: string; product_id: string }>();
      if (!sku || sku.product_id !== binding.productId) {
        return { outcome: "invalid_request", error: "skuId must belong to the referenced productId" };
      }
    }
    if (binding.offerId) {
      const offer = await db
        .prepare("SELECT id, sku_id FROM offers WHERE id = ?")
        .bind(binding.offerId)
        .first<{ id: string; sku_id: string }>();
      if (!offer || (binding.skuId && offer.sku_id !== binding.skuId)) {
        return { outcome: "invalid_request", error: "offerId must belong to the referenced skuId" };
      }
    }
  }

  const dedupedMedia = Array.from(new Set(input.mediaRefs));
  const check = await evaluateDraftBlockers(db, {
    headline,
    bodyCopy,
    mediaRefs: dedupedMedia,
    publicLinkId: input.publicLinkId ?? null,
    destinationId: input.destinationId ?? null,
    isVoluntaryShare: input.isVoluntaryShare ?? false,
    includesCustomerStory: input.includesCustomerStory ?? false,
    shareConsentEvidenceRef: input.shareConsentEvidenceRef ?? null,
  });

  const id = newId("mat");
  const nowStr = iso(input.now);
  const actor = `${principal.kind}:${principal.ref}`;

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO marketing_materials (
          id, creative_key, version, locale, headline, body_copy, media_refs,
          public_link_id, destination_id, is_voluntary_share, includes_customer_story,
          share_consent_evidence_ref, rights_evidence_ref, state, blocker_code,
          revision, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      )
      .bind(
        id,
        key,
        version,
        input.locale,
        headline,
        bodyCopy,
        JSON.stringify(dedupedMedia),
        input.publicLinkId ?? null,
        input.destinationId ?? null,
        input.isVoluntaryShare ? 1 : 0,
        input.includesCustomerStory ? 1 : 0,
        input.shareConsentEvidenceRef ?? null,
        input.rightsEvidenceRef ?? null,
        check.state,
        check.blockerCode,
        actor,
        nowStr,
        nowStr,
      ),
  ];

  for (const b of input.products) {
    stmts.push(
      db
        .prepare(
          "INSERT INTO material_products (material_id, product_id, sku_id, offer_id) VALUES (?, ?, ?, ?)",
        )
        .bind(id, b.productId, b.skuId ?? null, b.offerId ?? null),
    );
  }

  await db.batch(stmts);
  const row = await db
    .prepare("SELECT * FROM marketing_materials WHERE id = ?")
    .bind(id)
    .first<MarketingMaterialRow>();
  if (!row) return { outcome: "invalid_request", error: "failed to load created material" };
  return { outcome: "created", material: await toMaterialView(db, row) };
}

export async function updateMarketingMaterial(
  db: D1Database,
  principal: Principal,
  input: {
    readonly materialId: string;
    readonly expectedRevision: number;
    readonly headline?: string;
    readonly bodyCopy?: string;
    readonly mediaRefs?: readonly string[];
    readonly destinationId?: string | null;
    readonly publicLinkId?: string | null;
    readonly shareConsentEvidenceRef?: string | null;
    readonly markPublished?: boolean;
    readonly now?: Date;
  },
): Promise<UpdateMaterialResult> {
  if (principal.kind !== "owner" && principal.kind !== "agent") {
    return { outcome: "forbidden", error: "only owner or scoped agent may update marketing drafts" };
  }
  if (input.markPublished && principal.kind !== "owner") {
    return { outcome: "forbidden", error: "only owner may mark marketing materials as published" };
  }
  const current = await db
    .prepare("SELECT * FROM marketing_materials WHERE id = ?")
    .bind(input.materialId)
    .first<MarketingMaterialRow>();
  if (!current) return { outcome: "not_found", error: "material not found" };
  if (current.state === "PUBLISHED" || current.shop_private_draft === 1) {
    return { outcome: "immutable_published", error: "published revisions are immutable; create a new version" };
  }
  if (current.revision !== input.expectedRevision) {
    return { outcome: "conflict", error: "material revision conflict" };
  }

  const nextHeadline = input.headline !== undefined ? input.headline.trim() : current.headline;
  const nextBody = input.bodyCopy !== undefined ? input.bodyCopy.trim() : current.body_copy;
  const nextMedia =
    input.mediaRefs !== undefined
      ? Array.from(new Set(input.mediaRefs))
      : (JSON.parse(current.media_refs) as string[]);
  const nextDest = input.destinationId !== undefined ? input.destinationId : current.destination_id;
  const nextLink = input.publicLinkId !== undefined ? input.publicLinkId : current.public_link_id;
  const nextConsent =
    input.shareConsentEvidenceRef !== undefined
      ? input.shareConsentEvidenceRef
      : current.share_consent_evidence_ref;

  const check = await evaluateDraftBlockers(db, {
    headline: nextHeadline,
    bodyCopy: nextBody,
    mediaRefs: nextMedia,
    publicLinkId: nextLink,
    destinationId: nextDest,
    isVoluntaryShare: current.is_voluntary_share === 1,
    includesCustomerStory: current.includes_customer_story === 1,
    shareConsentEvidenceRef: nextConsent,
  });

  const nextState: MaterialState =
    input.markPublished && check.state === "READY" ? "PUBLISHED" : check.state;
  const nowStr = iso(input.now);

  await db
    .prepare(
      `UPDATE marketing_materials
       SET headline = ?, body_copy = ?, media_refs = ?, destination_id = ?, public_link_id = ?,
           share_consent_evidence_ref = ?, state = ?, blocker_code = ?, revision = ?, updated_at = ?
       WHERE id = ? AND revision = ?`,
    )
    .bind(
      nextHeadline,
      nextBody,
      JSON.stringify(nextMedia),
      nextDest,
      nextLink,
      nextConsent,
      nextState,
      check.blockerCode,
      current.revision + 1,
      nowStr,
      current.id,
      current.revision,
    )
    .run();

  const updated = await db
    .prepare("SELECT * FROM marketing_materials WHERE id = ?")
    .bind(current.id)
    .first<MarketingMaterialRow>();
  if (!updated) return { outcome: "not_found", error: "material missing after update" };
  return { outcome: "updated", material: await toMaterialView(db, updated) };
}

export async function listSocialDestinations(
  db: D1Database,
  principal: Principal,
): Promise<readonly SocialDestinationView[] | null> {
  if (principal.kind !== "owner" && principal.kind !== "agent") return null;
  const rows = await db
    .prepare("SELECT * FROM social_destinations ORDER BY platform ASC, handle ASC")
    .all<SocialDestinationRow>();
  return rows.results.map(toDestinationView);
}

export async function listMarketingMaterials(
  db: D1Database,
  principal: Principal,
): Promise<readonly MarketingMaterialView[] | null> {
  if (principal.kind !== "owner" && principal.kind !== "agent") return null;
  const rows = await db
    .prepare("SELECT * FROM marketing_materials WHERE shop_private_draft=0 ORDER BY updated_at DESC, id DESC LIMIT 200")
    .all<MarketingMaterialRow>();
  return Promise.all(rows.results.map((r) => toMaterialView(db, r)));
}
