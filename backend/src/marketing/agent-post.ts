// Panel plan, task 4.3: Routine-work organic social posting for agents.
//
// Posts only to owner-named VERIFIED organic Instagram/Telegram accounts via
// Zernio, checks price and stock when queued and again immediately before
// dispatch (out of stock or changed price holds the post), and stays fail-closed
// until `marketing.posts` is enabled and the owner names at least one account.
import type { SavePostRequest } from "@hsk-ai-shop/shared";
import { digestToken } from "../auth/credentials";
import { actorLabel, authorize, type Principal } from "../auth/policy";
import { listingTextProblems } from "../catalog/listing-text";
import { journalEntry, pauseActive } from "../db";
import { advertisedTextPrice } from "./advertised-price";
import {
  containsPersonalizedIdentifier,
  createMarketingMaterial,
  isTransactionalBotIdentity,
  type DestinationFormatContract,
  type SocialDestinationRow,
} from "./materials";
import {
  queueMarketingPublication,
  type MarketingPublicationView,
  type PublishGateBlockerCode,
} from "./publish";

export const AGENT_DAILY_POSTS = 20;

export interface AgentPostDestination {
  readonly id: string;
  readonly platform: "instagram" | "telegram";
  readonly handle: string;
}

export interface AgentPostSummary {
  readonly id: string;
  readonly material_id: string;
  readonly destination_id: string;
  readonly channel: "instagram" | "telegram";
  readonly handle: string;
  readonly locale: "tg" | "ru";
  readonly headline: string;
  readonly state: string;
  readonly blocker_code: string | null;
  readonly active_offer_id: string | null;
  readonly scheduled_for: string | null;
  readonly published_at: string | null;
  readonly external_post_url: string | null;
  readonly created_at: string;
}

export interface AgentPostListResult {
  readonly enabled: boolean;
  readonly posting_switch_on: boolean;
  readonly destinations: readonly AgentPostDestination[];
  readonly posts: readonly AgentPostSummary[];
}

export interface AgentSavedPostResult {
  readonly material_id: string | null;
  readonly queued: boolean;
  readonly publications: readonly MarketingPublicationView[];
  readonly to_fix: readonly string[];
  readonly waits_for_owner: readonly string[];
}

type PostCommandFailure = "forbidden" | "not_found" | "paused" | "operation_key_reused" | "invalid_request";

async function loadEligibleDestinations(db: D1Database): Promise<
  Array<{
    readonly row: SocialDestinationRow;
    readonly platform: "instagram" | "telegram";
    readonly maxCaptionChars: number;
  }>
> {
  const rows = await db
    .prepare(
      `SELECT * FROM social_destinations
       WHERE enabled = 1 AND capability_state = 'VERIFIED'
         AND channel_role = 'organic_marketing' AND provider = 'zernio'
         AND platform IN ('instagram', 'telegram')
       ORDER BY platform ASC, handle ASC`,
    )
    .all<SocialDestinationRow>();

  const out: Array<{
    readonly row: SocialDestinationRow;
    readonly platform: "instagram" | "telegram";
    readonly maxCaptionChars: number;
  }> = [];
  for (const row of rows.results) {
    if (row.platform !== "instagram" && row.platform !== "telegram") continue;
    if (isTransactionalBotIdentity(row.handle, row.external_account_ref)) continue;
    let maxCaptionChars = row.platform === "instagram" ? 2200 : 1024;
    try {
      const parsed = JSON.parse(row.format_contract) as Partial<DestinationFormatContract>;
      if (typeof parsed.maxCaptionChars === "number" && parsed.maxCaptionChars > 0) {
        maxCaptionChars = parsed.maxCaptionChars;
      }
    } catch {
      // Keep platform default
    }
    out.push({ row, platform: row.platform, maxCaptionChars });
  }
  return out;
}

export async function listAgentPosts(
  db: D1Database,
  principal: Principal,
  marketingPostsEnabled: boolean,
): Promise<{ outcome: "ok"; data: AgentPostListResult } | { outcome: "forbidden" }> {
  const auth = authorize(principal, { action: "marketing.read_work", resource: { type: "marketing" } });
  if (!auth.allow) return { outcome: "forbidden" };

  const destinations = await loadEligibleDestinations(db);
  const posts = await db
    .prepare(
      `SELECT p.id, p.material_id, p.destination_id, p.channel, d.handle, m.locale, m.headline,
              p.state, p.blocker_code, p.active_offer_id, p.scheduled_for, p.published_at,
              p.external_post_url, p.created_at
       FROM marketing_publications p
       JOIN marketing_materials m ON m.id = p.material_id
       JOIN social_destinations d ON d.id = p.destination_id
       WHERE m.shop_private_draft = 0
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT 50`,
    )
    .all<AgentPostSummary>();

  return {
    outcome: "ok",
    data: {
      enabled: marketingPostsEnabled && destinations.length > 0,
      posting_switch_on: marketingPostsEnabled,
      destinations: destinations.map(({ row, platform }) => ({
        id: row.id,
        platform,
        handle: row.handle,
      })),
      posts: posts.results,
    },
  };
}

function describeBlocker(code: PublishGateBlockerCode): { fix?: string; owner?: string } {
  switch (code) {
    case "offer_out_of_stock":
      return { fix: "stock: the offer is out of stock or expired; update stock first" };
    case "offer_price_changed":
      return { fix: "price: the price in the post text does not match the current verified offer price" };
    case "offer_price_unverified":
      return { fix: "price: remove ambiguous price claims or match the single fresh verified TJS offer price" };
    case "missing_media_rights":
      return { fix: "media_ids: use only approved product photos with verified rights" };
    case "public_link_paused":
      return { fix: "public_link_id: this tracked link is paused or missing" };
    case "personalized_share_identifier":
      return { fix: "text: remove phone numbers, emails, user IDs, or tracking tokens" };
    case "unapproved_destination":
      return { owner: "The named social account is not verified or enabled." };
    case "automation_paused":
      return { owner: "Automation is paused by the owner." };
    default:
      return { fix: `post: blocked (${code})` };
  }
}

export async function saveAgentPost(
  db: D1Database,
  principal: Principal,
  key: string,
  input: SavePostRequest,
  ctx: { readonly marketingPostsEnabled: boolean; readonly now?: Date },
): Promise<{ outcome: "ok"; data: AgentSavedPostResult } | { outcome: PostCommandFailure }> {
  const auth = authorize(principal, {
    action: "marketing.queue_post",
    resource: { type: "marketing" },
    operationKey: key,
  });
  if (!auth.allow) return { outcome: auth.code === "paused" ? "paused" : "forbidden" };

  const actor = actorLabel(principal);
  const action = "marketing.queue_post";
  const digest = await digestToken(JSON.stringify([action, actor, input]));

  const existing = await journalEntry(db, key);
  if (existing !== null) {
    if (existing.actor !== actor || existing.action !== action || existing.payload_hash !== digest || existing.result === null) {
      return { outcome: "operation_key_reused" };
    }
    return { outcome: "ok", data: JSON.parse(existing.result) as AgentSavedPostResult };
  }

  if (await pauseActive(db, ["automation"])) return { outcome: "paused" };

  const empty = (to_fix: string[], waits_for_owner: string[]): { outcome: "ok"; data: AgentSavedPostResult } => ({
    outcome: "ok",
    data: { material_id: null, queued: false, publications: [], to_fix, waits_for_owner },
  });

  if (!ctx.marketingPostsEnabled) {
    return empty([], ["Social posting is off. The owner has to enable marketing.posts and set the Zernio API key first."]);
  }

  const allDestinations = await loadEligibleDestinations(db);
  if (allDestinations.length === 0) {
    return empty([], ["No verified social accounts are named yet. The owner has to name the Instagram or Telegram account first."]);
  }

  const requestedIds = input.destination_ids ? [...new Set(input.destination_ids)] : null;
  const targets =
    requestedIds === null
      ? allDestinations
      : requestedIds
          .map((id) => allDestinations.find((d) => d.row.id === id))
          .filter((d): d is (typeof allDestinations)[number] => d !== undefined);
  if (requestedIds !== null && targets.length !== requestedIds.length) {
    return empty(["destination_ids: choose only verified accounts listed by post_list"], []);
  }

  const now = ctx.now ?? new Date();
  const nowIso = now.toISOString();
  const dayStart = `${nowIso.slice(0, 10)}T00:00:00.000Z`;
  const todayRow = await db
    .prepare("SELECT COUNT(*) AS n FROM marketing_publications WHERE created_by = ? AND created_at >= ?")
    .bind(actor, dayStart)
    .first<{ n: number }>();
  if ((todayRow?.n ?? 0) + targets.length > AGENT_DAILY_POSTS) {
    return empty([`daily_limit: at most ${String(AGENT_DAILY_POSTS)} social posts may be queued per day`], []);
  }

  const toFix: string[] = [];
  const textIssues = listingTextProblems({
    titleTj: input.headline,
    titleRu: input.headline,
    descriptionTj: input.body_copy,
    descriptionRu: input.body_copy,
  });
  if (textIssues.includes("prohibited_or_unlawful_goods")) {
    toFix.push("text: the Shop does not post prohibited or unlawful goods");
  }
  if (textIssues.includes("unsupported_claim")) {
    toFix.push("text: remove outcome guarantees, fake urgency, or free PRO claims");
  }
  if (containsPersonalizedIdentifier(input.headline) || containsPersonalizedIdentifier(input.body_copy)) {
    toFix.push("text: remove phone numbers, emails, customer IDs, or tracking tokens");
  }
  const combinedLength = `${input.headline.trim()}\n\n${input.body_copy.trim()}`.length;
  const minCaptionLimit = Math.min(...targets.map((d) => d.maxCaptionChars));
  if (combinedLength > minCaptionLimit) {
    toFix.push(`text: shorten headline and body_copy to at most ${String(minCaptionLimit)} characters`);
  }

  const product = await db
    .prepare("SELECT id, status FROM products WHERE id = ?")
    .bind(input.product_id)
    .first<{ id: string; status: string }>();
  if (!product) return { outcome: "not_found" };
  if (product.status !== "PUBLISHED") {
    toFix.push("product_id: publish the product on the website before posting it");
  }

  let resolvedSkuId: string | null = null;
  let resolvedOfferId: string | null = null;
  if (input.offer_id !== undefined) {
    const offer = await db
      .prepare(
        `SELECT o.id, o.sku_id, o.status, o.availability_state, o.available_qty, o.expires_at
         FROM offers o
         JOIN skus s ON s.id = o.sku_id
         WHERE o.id = ? AND s.product_id = ? AND s.status = 'ACTIVE'`,
      )
      .bind(input.offer_id, input.product_id)
      .first<{
        id: string;
        sku_id: string;
        status: string;
        availability_state: string;
        available_qty: number | null;
        expires_at: string | null;
      }>();
    if (!offer) {
      toFix.push("offer_id: offer does not belong to an active variant of this product");
    } else if (
      offer.status !== "PUBLISHED" ||
      offer.availability_state !== "in_stock" ||
      (offer.available_qty !== null && offer.available_qty <= 0) ||
      (offer.expires_at !== null && offer.expires_at <= nowIso)
    ) {
      toFix.push("stock: the selected offer is out of stock or not published");
    } else {
      resolvedSkuId = offer.sku_id;
      resolvedOfferId = offer.id;
    }
  } else {
    const liveOffers = await db
      .prepare(
        `SELECT o.id, o.sku_id
         FROM offers o
         JOIN skus s ON s.id = o.sku_id
         WHERE s.product_id = ? AND s.status = 'ACTIVE'
           AND o.status = 'PUBLISHED' AND o.availability_state = 'in_stock'
           AND (o.available_qty IS NULL OR o.available_qty > 0)
           AND (o.expires_at IS NULL OR o.expires_at > ?)
         ORDER BY o.id ASC`,
      )
      .bind(input.product_id, nowIso)
      .all<{ id: string; sku_id: string }>();

    if (liveOffers.results.length === 0) {
      toFix.push("stock: this product has no eligible in-stock published offer right now");
    } else if (
      liveOffers.results.length > 1 &&
      advertisedTextPrice(input.headline, input.body_copy).kind !== "none"
    ) {
      toFix.push("offer_id: specify the exact offer_id when the post mentions a price");
    } else {
      resolvedOfferId = liveOffers.results[0]?.id ?? null;
      resolvedSkuId = liveOffers.results[0]?.sku_id ?? null;
    }
  }

  let mediaRefs: string[] = [];
  if (input.media_ids !== undefined) {
    const uniqueMedia = [...new Set(input.media_ids)];
    if (uniqueMedia.length > 0) {
      const placeholders = uniqueMedia.map(() => "?").join(", ");
      const mediaRows = await db
        .prepare(
          `SELECT m.id
           FROM sku_media m
           JOIN skus s ON s.id = m.sku_id
           WHERE s.product_id = ? AND s.status = 'ACTIVE'
             AND m.id IN (${placeholders})
             AND m.status = 'APPROVED' AND m.accuracy_state = 'APPROVED'
             AND m.rights_state IN ('VERIFIED_OWNED', 'VERIFIED_SUPPLIER_LICENSE')`,
        )
        .bind(input.product_id, ...uniqueMedia)
        .all<{ id: string }>();
      if (mediaRows.results.length !== uniqueMedia.length) {
        toFix.push("media_ids: use only approved photos of this product with verified rights");
      } else {
        mediaRefs = uniqueMedia;
      }
    }
  } else if (resolvedSkuId !== null) {
    const autoMedia = await db
      .prepare(
        `SELECT id FROM sku_media
         WHERE sku_id = ? AND status = 'APPROVED' AND accuracy_state = 'APPROVED'
           AND rights_state IN ('VERIFIED_OWNED', 'VERIFIED_SUPPLIER_LICENSE')
         ORDER BY sort_order ASC, id ASC
         LIMIT 4`,
      )
      .bind(resolvedSkuId)
      .all<{ id: string }>();
    mediaRefs = autoMedia.results.map((r) => r.id);
  }

  if (targets.some((d) => d.platform === "instagram") && mediaRefs.length === 0) {
    toFix.push("media_ids: Instagram posts require at least one approved product photo");
  }

  if (toFix.length > 0 || resolvedOfferId === null) {
    return empty(toFix, []);
  }

  const creativeKey = `post_${(await digestToken(JSON.stringify([actor, key, digest]))).slice(0, 24)}`;
  const material = await createMarketingMaterial(db, principal, {
    creativeKey,
    locale: input.locale,
    headline: input.headline,
    bodyCopy: input.body_copy,
    mediaRefs,
    products: [{ productId: input.product_id, skuId: resolvedSkuId, offerId: resolvedOfferId }],
    publicLinkId: input.public_link_id ?? null,
    destinationId: targets[0]?.row.id ?? null,
    now,
  });
  let materialId: string;
  if (material.outcome === "created") {
    materialId = material.material.id;
  } else if (material.outcome === "duplicate") {
    const priorMat = await db
      .prepare("SELECT id FROM marketing_materials WHERE creative_key = ? AND version = 1 AND locale = ?")
      .bind(creativeKey, input.locale)
      .first<{ id: string }>();
    if (!priorMat) return empty(["post: failed to load existing draft"], []);
    materialId = priorMat.id;
  } else {
    if (material.outcome === "not_found") return { outcome: "not_found" };
    if (material.outcome === "forbidden") return { outcome: "forbidden" };
    return empty([`post: ${material.error}`], []);
  }

  const pubOpKey = `mpub_${(await digestToken(JSON.stringify([actor, key, "pub"]))).slice(0, 48)}`;
  const jobOpKey = `mjob_${(await digestToken(JSON.stringify([actor, key, "job"]))).slice(0, 48)}`;
  const queued = await queueMarketingPublication(db, principal, {
    materialId,
    destinationIds: targets.map((d) => d.row.id),
    scheduledFor: input.scheduled_for ?? null,
    operationKey: pubOpKey,
    jobOperationKey: jobOpKey,
    allowRoutineScope: true,
    now,
  });

  if (queued.outcome === "blocked") {
    const info = describeBlocker(queued.blockerCode);
    return {
      outcome: "ok",
      data: {
        material_id: materialId,
        queued: false,
        publications: queued.publications,
        to_fix: info.fix ? [info.fix] : [],
        waits_for_owner: info.owner ? [info.owner] : [],
      },
    };
  }
  if (queued.outcome !== "queued") {
    if (queued.outcome === "forbidden") return { outcome: "forbidden" };
    if (queued.outcome === "not_found") return { outcome: "not_found" };
    return { outcome: "invalid_request" };
  }

  const result: AgentSavedPostResult = {
    material_id: materialId,
    queued: true,
    publications: queued.publications,
    to_fix: [],
    waits_for_owner: [],
  };

  await db
    .prepare(
      `INSERT OR IGNORE INTO operation_journal (
        operation_key, actor, action, payload_hash, resource_type, resource_id,
        expected_revision, result_revision, result, created_at
      ) VALUES (?, ?, ?, ?, 'marketing_material', ?, 0, 1, ?, ?)`,
    )
    .bind(key, actor, action, digest, materialId, JSON.stringify(result), nowIso)
    .run();

  return { outcome: "ok", data: result };
}
