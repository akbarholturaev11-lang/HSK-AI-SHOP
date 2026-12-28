// The one call that takes a LakLak product to the website and keeps it right
// (owner decisions O1-O4 of 2026-12-28). An agent sends the parts it knows; each
// part is saved through the same guarded command the owner's screens use, so
// this file only decides the order and says plainly what is still missing.
//
// Every step compares first and writes only a difference. Repeating the call
// after a lost answer, or with one corrected part, therefore changes nothing
// twice and needs no revision numbers from the agent.
import { ROUTINE_SCOPE, type PublicationBlocker, type SavedProduct, type SaveProductRequest } from "@hsk-ai-shop/shared";
import { digestToken } from "../auth/credentials";
import { payloadHash } from "../auth/operator";
import { actorLabel, authorize, pauseScopesFor, type Principal } from "../auth/policy";
import type { DependentInsert, SqlValue } from "../db";
import { canReadEvidence, loadEvidence } from "../evidence/store";
import { bindSkuMedia, listPublicSkuMedia, PHOTO_FROM, reviewSkuMedia } from "../media";
import { runUpdate } from "../operations";
import { OFFER_MATERIAL_COLUMNS, offerRevision, type OfferMaterial } from "./admin";
import { createOffer, createProduct, editProductText, normalizeValue, resolveSku, type CatalogDenial } from "./index";
import { listingTextProblems } from "./listing-text";
import {
  AGENT_DAILY_PUBLICATIONS, AGENT_DAILY_TAKE_OFFS, countToday, createD1PricePolicy, dayNoticeId, dayNumberTaken, ownerNotice, priceJumpKey, publishWebsiteOffer,
  somoni, takenOffKey,
} from "./publication";
import { SOURCE_LIMITS } from "./sources";

// O4: a published price that moved further than this waits for the owner.
export const PRICE_JUMP_PERCENT = 30;
// What the history keeps in front of an agent's reason for a take-off, so its
// words can never read as one of the server's own reasons.
const TAKEN_OFF = "taken_off: ";

export interface SaveProductContext {
  media: R2Bucket;
  origin: string;
  now?: Date;
}
export type SaveProductResult = { outcome: "ok"; saved: SavedProduct } | { outcome: CatalogDenial };

interface ProductRow {
  id: string; slug: string; status: string; revision: number; tags: string; categories: string;
  title_tj: string; title_ru: string; description_tj: string | null; description_ru: string | null;
}
interface OfferRow extends OfferMaterial {
  id: string; status: string; revision: number;
  price_tjs_minor: number | null; available_qty: number | null; observed_at: string | null; expires_at: string | null;
  destination_ref: string | null;
}

// A refused step ends the call: the same call may be repeated.
class Refused extends Error {
  constructor(readonly outcome: CatalogDenial) { super(outcome); }
}
// "duplicate" is left to the caller: another call made the same thing first.
const DENIED: ReadonlySet<string> = new Set<CatalogDenial>(["unauthorized", "forbidden", "not_found", "invalid_request", "paused", "revoked", "key_reused", "conflict", "not_publishable"]);
function settled<T extends { outcome: string }>(r: T): T {
  if (DENIED.has(r.outcome)) throw new Refused(r.outcome as CatalogDenial);
  return r;
}

// Any address of one product page, with tracking or another language, is the
// same listing. null when it is not a product page.
export function laklakListing(raw: string): { number: string; url: string } | null {
  const m = /^https:\/\/(?:www\.)?laklak\.tj\/(tg|ru|en)\/products\/([1-9][0-9]{0,11})\/?(?:[?#]|$)/.exec(raw.trim());
  return m === null ? null : { number: m[2] as string, url: `https://laklak.tj/${m[1] as string}/products/${m[2] as string}` };
}
const listingUrls = (number: string) => ["tg", "ru", "en"].map((lang) => `https://laklak.tj/${lang}/products/${number}`);

const OWNER_PUTS_BACK = "This product was taken off the website. Only the owner puts it back.";
const NEEDS = {
  variant: "variant: pack_qty, and attributes when the item has a colour, size or level",
  laklak: "laklak: the product page, price and stock, with a new screenshot",
  photo: "photo: a square WebP of this exact item",
} as const;
// What each refusal means for the agent, in one plain sentence.
const BLOCKED: Partial<Record<PublicationBlocker, { fix?: string; owner?: string }>> = {
  prohibited_or_unlawful_goods: { fix: "text: the Shop does not sell this kind of goods" },
  unsupported_claim: { fix: "text: remove promises of results, false urgency and free PRO" },
  missing_localized_copy: { fix: "text: Tajik and Russian title and description" },
  no_active_category: { fix: "text: choose an active category" },
  missing_channel_destination: { fix: NEEDS.laklak },
  missing_price: { fix: NEEDS.laklak },
  stale_availability: { fix: "laklak: look at the page again and send a new screenshot" },
  not_available: { fix: "laklak: the page shows no stock; send it again when it is back" },
  missing_or_revoked_media_rights: { fix: NEEDS.photo },
  daily_limit: { fix: `publish: ${String(AGENT_DAILY_PUBLICATIONS)} products already went live today; repeat this call tomorrow` },
  removed_by_owner: { owner: OWNER_PUTS_BACK },
  missing_margin_policy: { owner: "The owner has to save the profit limits once in the Shop's finance settings." },
};

export async function saveProduct(db: D1Database, principal: Principal, key: string, input: SaveProductRequest, ctx: SaveProductContext): Promise<SaveProductResult> {
  if (principal.kind !== "agent" || !principal.scopes.includes(ROUTINE_SCOPE)) return { outcome: "forbidden" };
  try {
    return { outcome: "ok", saved: await save(db, principal, key, input, ctx) };
  } catch (err) {
    if (err instanceof Refused) return { outcome: err.outcome };
    throw err;
  }
}

async function save(db: D1Database, principal: Principal, key: string, input: SaveProductRequest, ctx: SaveProductContext): Promise<SavedProduct> {
  const now = ctx.now ?? new Date();
  const fix = new Set<string>(), owner = new Set<string>();
  // One key per step and starting state: a repeat finds the step done, a
  // correction under the same key is a new step.
  const stepKey = async (step: string, target: string, revision: number) =>
    `ps_${(await digestToken(JSON.stringify([principal.ref, key, step, target, revision]))).slice(0, 48)}`;

  // 1. Which product. The listing link is enough for one that exists.
  const listing = input.laklak === undefined ? null : laklakListing(input.laklak.url);
  if (input.laklak !== undefined && listing === null) fix.add("laklak: url must be a product page, for example https://laklak.tj/ru/products/123");
  const listed = listing === null ? [] : (await db
    .prepare("SELECT o.sku_id, s.product_id FROM offers o JOIN skus s ON s.id = o.sku_id WHERE o.channel = 'laklak' AND o.destination_ref IN (?, ?, ?) ORDER BY o.id")
    .bind(...listingUrls(listing.number)).all<{ sku_id: string; product_id: string }>()).results;
  let skuId: string | null = input.sku_id ?? null;
  let productId: string | null = input.product_id ?? null;
  if (skuId !== null) {
    const sku = await db.prepare("SELECT product_id FROM skus WHERE id = ? AND status = 'ACTIVE'").bind(skuId).first<{ product_id: string }>();
    if (sku === null || (productId !== null && sku.product_id !== productId)) throw new Refused("not_found");
    productId = sku.product_id;
  } else if (listed[0] !== undefined) {
    productId ??= listed[0].product_id;
    if (input.variant === undefined) {
      if (listed.length === 1) skuId = listed[0].sku_id;
      else fix.add(`sku_id: this listing has several variants, name one: ${listed.map((l) => l.sku_id).join(", ")}`);
    }
  }
  const elsewhere = listed.find((l) => l.product_id !== productId);
  if (productId !== null && elsewhere !== undefined) {
    fix.add(`laklak: this listing already belongs to product ${elsewhere.product_id}`);
    skuId = input.sku_id ?? null;
  }

  // 2. Texts, category and tags.
  let product = await loadProduct(db, productId === null ? { slug: input.text?.slug ?? "" } : { id: productId });
  if (productId !== null && product === null) throw new Refused("not_found");
  if (input.take_off_sale !== undefined) {
    const alone = [input.text, input.variant, input.laklak, input.photo].every((part) => part === undefined) && input.publish !== true;
    if (!alone || product === null) {
      return answer(ctx.origin, null, null, null, ["take_off_sale: nothing was taken off; send it with product_id or sku_id and no other part, catalog_list_products shows the ids"]);
    }
    return takeOffSale(db, principal, { product, skuId, reason: input.take_off_sale.reason, stepKey, origin: ctx.origin, now });
  }
  const text = input.text === undefined ? undefined : { ...input.text, ...(input.text.tags === undefined ? {} : { tags: plainTags(input.text.tags) }) };
  let slugTaken = false;
  if (productId === null && product !== null && product.title_ru !== text?.title_ru) {
    fix.add(`text: the address ${product.slug} belongs to product ${product.id}; send that product_id or choose another slug`);
    product = null;
    slugTaken = true;
  }
  if (text !== undefined && !slugTaken) {
    const tags = text.tags ?? (product === null ? [] : JSON.parse(product.tags) as string[]);
    const wrong = listingTextProblems({ titleTj: text.title_tj, titleRu: text.title_ru, descriptionTj: text.description_tj, descriptionRu: text.description_ru, extra: tags });
    for (const problem of wrong) fix.add(BLOCKED[problem]?.fix ?? problem);
    const active = (await db.prepare("SELECT slug FROM categories WHERE status = 'ACTIVE' ORDER BY sort_order, slug").all<{ slug: string }>()).results.map((c) => c.slug);
    const categoriesOk = text.categories.every((c) => active.includes(c));
    if (!categoriesOk) fix.add(`text: categories must be from: ${active.join(", ")}`);
    if (product === null && text.slug === undefined) fix.add("text: slug, the web address of a new product");
    const body = {
      titleTj: text.title_tj, titleRu: text.title_ru, descriptionTj: text.description_tj, descriptionRu: text.description_ru,
      categories: text.categories, ...(text.tags === undefined ? {} : { tags: text.tags }), now,
    };
    if (wrong.length === 0 && categoriesOk && product === null && text.slug !== undefined) {
      const made = settled(await createProduct(db, principal, { ...body, key: await stepKey("product", text.slug, 0), slug: text.slug, scope: "educational" }));
      if ("productId" in made) product = await loadProduct(db, { id: made.productId });
      else fix.add(`text: the address ${text.slug} is taken, choose another slug`);
    } else if (wrong.length === 0 && categoriesOk && product !== null && !sameText(product, text)) {
      settled(await editProductText(db, principal, { ...body, key: await stepKey("text", product.id, product.revision), productId: product.id, expectedRevision: product.revision }));
      product = await loadProduct(db, { id: product.id });
    }
  }
  if (product === null) {
    if (text === undefined) fix.add("text: Tajik and Russian title and description, category and slug");
    if (input.variant === undefined) fix.add(NEEDS.variant);
    if (input.laklak === undefined) fix.add(NEEDS.laklak);
    if (input.photo === undefined) fix.add(NEEDS.photo);
    return answer(ctx.origin, null, null, null, fix);
  }

  // 3. The exact variant.
  if (skuId === null && input.variant !== undefined) {
    const sku = await resolveSku(db, principal, {
      key: await stepKey("variant", `${product.id}:${JSON.stringify(input.variant)}`, 0),
      productId: product.id, attributes: input.variant.attributes, packQty: input.variant.pack_qty, now,
    });
    if (sku.outcome === "invalid_request") fix.add("variant: up to 8 attributes with a value each; the pack goes only in pack_qty");
    else settled(sku);
    if ("skuId" in sku) skuId = sku.skuId;
    else if ("candidates" in sku) fix.add(`variant: not clear which one it is; send sku_id if it is one of ${sku.candidates.join(", ")}, or fuller attributes`);
  } else if (skuId === null && listed.length < 2) {
    const own = (await db.prepare("SELECT id FROM skus WHERE product_id = ? AND status = 'ACTIVE' ORDER BY id LIMIT 2").bind(product.id).all<{ id: string }>()).results;
    if (own[0] !== undefined && own.length === 1) skuId = own[0].id;
    else fix.add(own.length === 0 ? NEEDS.variant : "sku_id: this product has several variants, name one");
  }

  // 4. What the LakLak page shows.
  let offer = skuId === null ? null : await loadOffer(db, skuId);
  let jumped = false;
  if (skuId !== null && input.laklak !== undefined && listing !== null && elsewhere === undefined) {
    if (offer === null) {
      settled(await createOffer(db, principal, { key: await stepKey("offer", skuId, 0), skuId, channel: "laklak", now }));
      offer = await loadOffer(db, skuId);
    }
    if (offer !== null) {
      const seen = await observeListing(db, principal, { key: await stepKey("listing", offer.id, offer.revision), offer, product, url: listing.url, seen: input.laklak, now });
      if (seen === "screenshot_missing") fix.add("laklak: evidence_id must be a screenshot you uploaded");
      if (seen === "screenshot_old") fix.add("laklak: this screenshot is older than the last check, take a new one");
      jumped = typeof seen === "object";
      if (typeof seen === "object") owner.add(`The price moved from ${seen.from} to ${seen.to} somoni, so the product left the website. If it is right, the owner publishes it again.`);
      offer = await loadOffer(db, skuId);
    }
  }

  // 5. The photo. Only the owner's own is approved here (O3).
  if (skuId !== null && input.photo !== undefined) {
    const photo = await savePhoto(db, principal, ctx.media, { skuId, photo: input.photo, stepKey, now });
    if (photo === "missing") fix.add("photo: evidence_id must be a photo you uploaded");
    if (photo === "not_square") fix.add("photo: send it as a square WebP, 480-2048 px, up to 1.5 MB");
  }

  // 6. The website.
  if (offer === null) {
    if (input.laklak === undefined) fix.add(NEEDS.laklak);
    if (input.photo === undefined && (skuId === null || (await listPublicSkuMedia(db, skuId)).length === 0)) fix.add(NEEDS.photo);
  } else if (offer.status !== "PUBLISHED") {
    const publish = input.publish !== false && fix.size === 0;
    const r = await publishWebsiteOffer(db, principal, {
      key: await stepKey("publish", offer.id, offer.revision), offerId: offer.id, expectedRevision: offer.revision,
      pricePolicy: createD1PricePolicy(db), now, ...(publish ? {} : { dryRun: true }),
    });
    if (r.outcome === "blocked" || r.outcome === "dry_run") {
      const waiting = skuId !== null && await supplierPhotoWaits(db, skuId);
      for (const code of r.evaluation.blockers) {
        if (code === "missing_or_revoked_media_rights" && waiting) owner.add("The photo comes from a supplier. The owner approves it, or send the owner's own photo.");
        else if (BLOCKED[code]?.owner !== undefined) { if (code !== "removed_by_owner" || !jumped) owner.add(BLOCKED[code].owner); }
        else if (code !== "stale_availability" || !r.evaluation.blockers.includes("missing_price")) fix.add(BLOCKED[code]?.fix ?? code);
      }
    } else if (r.outcome !== "published" && r.outcome !== "replayed") throw new Refused(r.outcome);
    offer = skuId === null ? null : await loadOffer(db, skuId);
  }
  return answer(ctx.origin, product, skuId, offer, fix, owner);
}

function answer(origin: string, product: ProductRow | null, skuId: string | null, offer: OfferRow | null, fix: Iterable<string>, owner: Iterable<string> = []): SavedProduct {
  const live = offer?.status === "PUBLISHED" && product !== null && product.status !== "UNPUBLISHED";
  return {
    product_id: product?.id ?? null, sku_id: skuId, offer_id: offer?.id ?? null,
    url: live ? `${origin}/p/${product.slug}` : null, on_website: live,
    price_tjs: offer?.price_tjs_minor == null ? null : offer.price_tjs_minor / 100, check_again_by: offer?.expires_at ?? null,
    to_fix: [...fix], waits_for_owner: [...owner],
  };
}

async function loadProduct(db: D1Database, by: { id: string } | { slug: string }): Promise<ProductRow | null> {
  return db.prepare(`SELECT id, slug, status, revision, tags, title_tj, title_ru, description_tj, description_ru,
      (SELECT json_group_array(c.slug) FROM json_each(category_ids) j JOIN categories c ON c.id = j.value) AS categories
    FROM products WHERE scope = 'educational' AND ${"id" in by ? "id" : "slug"} = ?`).bind("id" in by ? by.id : by.slug).first<ProductRow>();
}

// A tag is one word: "#HSK 1" is saved as "hsk-1".
const plainTags = (tags: readonly string[]) => tags.map((t) => normalizeValue(t).replace(/^#+/, "").trim().replace(/[\s#]+/g, "-")).filter((t) => t !== "");
const list = (values: readonly string[]) => JSON.stringify([...new Set(values)].sort());
function sameText(p: ProductRow, t: NonNullable<SaveProductRequest["text"]>): boolean {
  return p.title_tj === t.title_tj && p.title_ru === t.title_ru && p.description_tj === t.description_tj && p.description_ru === t.description_ru &&
    list(JSON.parse(p.categories) as string[]) === list(t.categories) && (t.tags === undefined || list(JSON.parse(p.tags) as string[]) === list(t.tags));
}

const loadOffer = (db: D1Database, skuId: string) => db
  .prepare(`SELECT id, revision, ${OFFER_MATERIAL_COLUMNS.join(", ")} FROM offers WHERE sku_id = ? AND channel = 'laklak'`)
  .bind(skuId).first<OfferRow>();

const material = (offer: OfferRow) => Object.fromEntries(OFFER_MATERIAL_COLUMNS.map((c) => [c, offer[c]])) as OfferMaterial;

async function ownImage(db: D1Database, principal: Principal, id: string) {
  const ev = await loadEvidence(db, id);
  return ev !== null && ev.content_type.startsWith("image/") && await canReadEvidence(db, ev, principal) ? ev : null;
}

// Saves price and stock as the screenshot shows them. The facts count from the
// moment the screenshot arrived. A published price that moved too far is saved
// too, but the offer leaves the website until the owner puts it back, or until
// the price proves to have been misread and is near the old one again.
async function observeListing(db: D1Database, principal: Principal, i: {
  key: string; offer: OfferRow; product: ProductRow; url: string; seen: NonNullable<SaveProductRequest["laklak"]>; now: Date;
}): Promise<"saved" | "same" | "screenshot_missing" | "screenshot_old" | { from: number; to: number }> {
  const { offer, seen } = i;
  const ev = await ownImage(db, principal, seen.evidence_id);
  if (ev === null) return "screenshot_missing";
  const price = Math.round(seen.price_tjs * 100);
  const inStock = seen.in_stock && seen.qty !== 0;
  const observedAt = new Date(ev.created_at).toISOString();
  const before = material(offer);
  const old = offer.price_tjs_minor;
  const known = offer.status === "PUBLISHED" ? old : await priceBeforeJump(db, offer);
  const far = known !== null && known > 0 && Math.abs(price - known) * 100 > known * PRICE_JUMP_PERCENT;
  const held = offer.status === "PUBLISHED" && far, corrected = offer.status === "UNPUBLISHED" && known !== null && !far;
  const after: OfferMaterial = {
    ...before, price_tjs_minor: price, availability_state: inStock ? "in_stock" : "out_of_stock", available_qty: inStock ? seen.qty ?? null : 0,
    observed_at: observedAt, expires_at: new Date(Date.parse(observedAt) + SOURCE_LIMITS.defaultTtlMs).toISOString(), destination_ref: i.url,
    ...(held ? { status: "UNPUBLISHED" } : {}),
    // Back to a draft: the same call then publishes it through every check.
    ...(corrected ? { status: "DRAFT" } : {}),
  };
  const changed = OFFER_MATERIAL_COLUMNS.filter((c) => before[c] !== after[c]);
  if (changed.length === 0) return "same";
  // The same screenshot may correct what was read from it; an older one may not.
  if (offer.observed_at !== null && observedAt < offer.observed_at) return "screenshot_old";
  const fields: Record<string, SqlValue> = {
    listing_url: i.url, price_tjs_minor: price, availability_state: after.availability_state, available_qty: after.available_qty, evidence_id: ev.id,
  };
  const decision = authorize(principal, {
    action: "offer.observe_listing", resource: { type: "offer" }, fields: Object.keys(fields), operationKey: i.key, expectedRevision: offer.revision,
  }, i.now);
  if (!decision.allow) throw new Refused(decision.code);
  const actor = actorLabel(principal), at = i.now.toISOString();
  const rows: DependentInsert[] = [await offerRevision(db, {
    offerId: offer.id, rowRevision: offer.revision + 1, changed, before, after, reason: held ? "price_jump" : null, evidenceRef: ev.id, actor, key: i.key, at,
  })];
  if (held) rows.push(ownerNotice({
    id: `alt_${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`, dedupeKey: priceJumpKey(offer.id), category: "source_degraded", severity: "material",
    title: `Нарх кескин ўзгарди: ${i.product.title_ru}`,
    summary: `${somoni(known)} эди, LakLak’да энди ${somoni(price)}. Товар сайтдан вақтинча олинди. Нарх тўғри бўлса, уни очиб, қайта нашр қилинг.`,
    productId: i.product.id, actor, needsOwner: true, at,
  }));
  settled(await runUpdate(db, {
    table: "offers", id: offer.id, expectedRevision: offer.revision,
    operation: { key: i.key, actor, action: "offer.observe_listing", payloadHash: await payloadHash("offer.observe_listing", offer.id, fields) },
    credentialId: principal.credentialId, pauseScopes: pauseScopesFor(decision.rule, principal),
    set: { ...after, updated_at: at }, resourceType: "offer", audit: { changed: changed.length, held: held ? 1 : 0 }, rows,
    ...(corrected ? { updates: [{
      table: "owner_alerts", where: [{ column: "dedupe_key", op: "=", value: priceJumpKey(offer.id) }, { column: "state", op: "<>", value: "RESOLVED" }],
      set: { state: "RESOLVED", resolved_by: actor, resolved_at: at, updated_at: at },
    }] } : {}),
  }));
  return held ? { from: known / 100, to: price / 100 } : "saved";
}

// The price it had on the website, when a price jump and nothing else took it
// off. null when the owner did, by hand or through an agent: that stays the
// owner's decision.
async function priceBeforeJump(db: D1Database, offer: OfferRow): Promise<number | null> {
  if (offer.status !== "UNPUBLISHED") return null;
  const last = await db.prepare(`SELECT reason, before_values FROM catalog_revisions WHERE entity_type = 'offer' AND entity_id = ?
    AND (reason GLOB ? OR EXISTS (SELECT 1 FROM json_each(changed_fields) WHERE value = 'status')) ORDER BY material_revision DESC LIMIT 1`)
    .bind(offer.id, `${TAKEN_OFF}*`).first<{ reason: string | null; before_values: string }>();
  return last?.reason === "price_jump" ? (JSON.parse(last.before_values) as OfferRow).price_tjs_minor : null;
}

// The owner asked an agent to take a product off sale (owner decision
// 2026-12-29). The same state as the owner's own button: the offer leaves the
// website, the product and its facts stay. Nothing an agent sends later brings
// it back, a corrected price included.
async function takeOffSale(db: D1Database, principal: Principal, i: {
  product: ProductRow; skuId: string | null; reason: string; origin: string; now: Date;
  stepKey: (step: string, target: string, revision: number) => Promise<string>;
}): Promise<SavedProduct> {
  const { product, reason, now } = i;
  const offers = (await db
    .prepare(`SELECT o.sku_id, o.id, o.revision, ${OFFER_MATERIAL_COLUMNS.map((c) => `o.${c}`).join(", ")} FROM offers o JOIN skus s ON s.id = o.sku_id
      WHERE s.product_id = ? AND s.status = 'ACTIVE' AND o.channel = 'laklak' ORDER BY o.id`)
    .bind(product.id).all<OfferRow & { sku_id: string }>()).results.filter((o) => i.skuId === null || o.sku_id === i.skuId);
  // On sale now, or off only until its price proves to have been misread.
  const mayReturn = await Promise.all(offers.map((o) => priceBeforeJump(db, o)));
  const open = offers.filter((o, n) => o.status === "PUBLISHED" || typeof mayReturn[n] === "number");
  if (open.length > 1) {
    const { url, on_website } = answer(i.origin, product, null, open.find((o) => o.status === "PUBLISHED") ?? null, []);
    const which = `sku_id: nothing was taken off; several variants are on sale, send one call for each the owner named: ${open.map((o) => o.sku_id).join(", ")}`;
    return { ...answer(i.origin, product, null, null, [which]), url, on_website };
  }
  const offer = open[0];
  if (offer === undefined) {
    const only = offers.length === 1 ? offers[0] : undefined;
    return answer(i.origin, product, only?.sku_id ?? i.skuId, only ?? null, [], offers.some((o) => o.status === "UNPUBLISHED") ? [OWNER_PUTS_BACK] : []);
  }

  // One key per call and offer whatever its revision: a late repeat of this
  // call never takes off what the owner has put back since.
  const key = await i.stepKey("off", offer.id, 0);
  const decision = authorize(principal, {
    action: "offer.take_off_sale", resource: { type: "offer" }, fields: ["reason"], operationKey: key, expectedRevision: offer.revision,
  }, now);
  if (!decision.allow) throw new Refused(decision.code);
  const actor = actorLabel(principal), at = now.toISOString();
  const hash = await payloadHash("offer.take_off_sale", offer.id, { reason });
  const before = material(offer);
  const history = await offerRevision(db, {
    offerId: offer.id, rowRevision: offer.revision + 1, changed: offer.status === "PUBLISHED" ? ["status"] : [], before, after: { ...before, status: "UNPUBLISHED" },
    reason: `${TAKEN_OFF}${reason}`, evidenceRef: null, actor, key, at,
  });
  for (let number = await countToday(db, "off", now) + 1; number <= AGENT_DAILY_TAKE_OFFS; number++) {
    // It stays open until the owner has seen it: an agent can mistake the product.
    const notice = ownerNotice({
      id: dayNoticeId("off", now, number), dedupeKey: takenOffKey(offer.id), category: "report_digest", severity: "material",
      title: `Сотувдан олинди: ${product.title_ru}`,
      summary: `Буни агент қилди. Сабаби: «${reason}». Қайтариш фақат сизда: товарни очиб, қайта нашр қилинг.`,
      productId: product.id, actor, needsOwner: true, at,
    });
    try {
      settled(await runUpdate(db, {
        table: "offers", id: offer.id, expectedRevision: offer.revision,
        operation: { key, actor, action: "offer.take_off_sale", payloadHash: hash },
        credentialId: principal.credentialId, pauseScopes: pauseScopesFor(decision.rule, principal),
        set: { status: "UNPUBLISHED", updated_at: at }, resourceType: "offer", rows: [history, notice],
        // This notice takes the place of one about its price.
        updates: [{
          table: "owner_alerts", where: [{ column: "dedupe_key", op: "=", value: priceJumpKey(offer.id) }, { column: "state", op: "<>", value: "RESOLVED" }],
          set: { state: "RESOLVED", resolved_by: actor, resolved_at: at, updated_at: at },
        }],
      }));
      return answer(i.origin, product, offer.sku_id, await loadOffer(db, offer.sku_id), [], [OWNER_PUTS_BACK]);
    } catch (err) {
      if (!dayNumberTaken(err)) throw err;
    }
  }
  return answer(i.origin, product, offer.sku_id, offer, [
    `take_off_sale: ${String(AGENT_DAILY_TAKE_OFFS)} products were already taken off today; the owner can take it off in the admin panel, or repeat this call tomorrow`,
  ]);
}

async function savePhoto(db: D1Database, principal: Principal, media: R2Bucket, i: {
  skuId: string; photo: NonNullable<SaveProductRequest["photo"]>; stepKey: (step: string, target: string, revision: number) => Promise<string>; now: Date;
}): Promise<"saved" | "missing" | "not_square"> {
  const { photo, skuId } = i;
  const ev = await ownImage(db, principal, photo.evidence_id);
  if (ev === null) return "missing";
  const find = () => db.prepare("SELECT id, revision, status FROM sku_media WHERE sku_id = ? AND evidence_id = ?").bind(skuId, ev.id).first<{ id: string; revision: number; status: string }>();
  let row = await find();
  if (row === null) {
    // Further photos come after the ones already there.
    const { n } = (await db.prepare("SELECT count(*) AS n FROM sku_media WHERE sku_id = ?").bind(skuId).first<{ n: number }>()) ?? { n: 0 };
    settled(await bindSkuMedia(db, principal, {
      key: await i.stepKey("photo", `${skuId}:${ev.id}`, 0), skuId, evidenceId: ev.id, rightsNote: PHOTO_FROM[photo.from],
      altTj: photo.alt_tj, altRu: photo.alt_ru, sortOrder: Math.min(n, 100), now: i.now,
    }));
    row = await find();
  }
  if (row === null || row.status !== "PENDING" || photo.from === "supplier") return "saved";
  const r = await reviewSkuMedia(db, media, principal, {
    key: await i.stepKey("photo_ok", row.id, row.revision), mediaId: row.id, expectedRevision: row.revision,
    rightsState: "VERIFIED_OWNED", accuracyState: "APPROVED", altTj: photo.alt_tj, altRu: photo.alt_ru, now: i.now,
  });
  // The one thing left to refuse here is the picture itself.
  if (r.outcome === "invalid_request") return "not_square";
  if (r.outcome === "forbidden") return "saved";
  settled(r);
  return "saved";
}

const supplierPhotoWaits = async (db: D1Database, skuId: string) => (await db
  .prepare("SELECT 1 FROM sku_media WHERE sku_id = ? AND status = 'PENDING' AND rights_note = ? LIMIT 1").bind(skuId, PHOTO_FROM.supplier).first()) !== null;
