// The one call that takes a product to the website and keeps it right (owner
// decisions O1-O4 of 2026-12-28): one sold on LakLak, or one the Shop buys in
// China for the customer (owner decision 2026-12-29, S01.03). An agent sends the parts it knows; each
// part is saved through the same guarded command the owner's screens use, so
// this file only decides the order and says plainly what is still missing.
//
// Every step compares first and writes only a difference. Repeating the call
// after a lost answer, or with one corrected part, therefore changes nothing
// twice and needs no revision numbers from the agent.
import { ROUTINE_SCOPE, type PublicationBlocker, type SavedProduct, type SaveProductRequest, type VariantNames } from "@hsk-ai-shop/shared";
import { digestToken } from "../auth/credentials";
import { payloadHash } from "../auth/operator";
import { actorLabel, authorize, pauseScopesFor, type Principal } from "../auth/policy";
import type { DependentInsert, SqlValue } from "../db";
import { canReadEvidence, loadEvidence } from "../evidence/store";
import { validateApprovedUrl } from "../intake";
import { bindSkuMedia, listPublicSkuMedia, PHOTO_FROM, reviewSkuMedia } from "../media";
import { runUpdate } from "../operations";
import { convertToTjsMinor } from "../pricing/quote";
import { OFFER_MATERIAL_COLUMNS, offerRevision, type OfferMaterial } from "./admin";
import { type Channel, createOffer, createProduct, editProductText, editSkuNames, normalizeValue, resolveSku, type CatalogDenial } from "./index";
import { listingTextProblems } from "./listing-text";
import {
  AGENT_DAILY_PUBLICATIONS, AGENT_DAILY_TAKE_OFFS, countToday, createD1PricePolicy, dayNoticeId, dayNumberTaken, ownerNotice, priceJumpKey, publishWebsiteOffer,
  somoni, takenOffKey,
} from "./publication";
import { attachSource, observeSource, SOURCE_LIMITS } from "./sources";

// O4: a published price that moved further than this waits for the owner.
export const PRICE_JUMP_PERCENT = 30;
// The approximate price of goods from China stays on the website this long
// after a look at the seller's page: it binds nobody, and the exact price is
// looked up again for every order (S06.04a). The yuan rate may be as old.
const CHINA_LIFE_MS = SOURCE_LIMITS.maxTtlMs;
// Standard cargo, a planning estimate and never a promise (S01.05).
const CHINA_DAYS = { min: 25, max: 35 } as const;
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
  id: string; status: string; revision: number; channel: Channel;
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
// The seller's page in China without tracking. null for a short link or a page
// that is not one product.
export function supplierListing(raw: string): { provider: string; ref: string; url: string } | null {
  const checked = validateApprovedUrl(raw.trim());
  if (!checked.ok || checked.domainChannel !== "china") return null;
  const u = new URL(checked.url), provider = checked.inferredProvider;
  const ref = u.searchParams.get("goods_id") ?? u.searchParams.get("id") ?? /\/(\d+)(?:\.html)?\/?$/.exec(u.pathname)?.[1] ?? "";
  if (!/^[1-9]\d{4,19}$/.test(ref)) return null;
  const pages: Record<string, string> = {
    "1688": `https://detail.1688.com/offer/${ref}.html`, taobao: `https://item.taobao.com/item.htm?id=${ref}`,
    tmall: `https://detail.tmall.com/item.htm?id=${ref}`, pinduoduo: `https://mobile.yangkeduo.com/goods.html?goods_id=${ref}`,
  };
  return { provider, ref, url: pages[provider] ?? `${u.origin}/${ref}.html` };
}
const listingUrls = (number: string) => ["tg", "ru", "en"].map((lang) => `https://laklak.tj/${lang}/products/${number}`);

const OWNER_PUTS_BACK = "This product was taken off the website. Only the owner puts it back.";
const NEEDS = {
  variant: "variant: pack_qty, and attributes when the item has a colour, size or level",
  laklak: "laklak: the product page, price and stock, with a new screenshot",
  china: "china: the seller's page, the price in yuan and stock, with a new screenshot",
  where: "laklak or china: where it is sold, with the price, stock and a new screenshot of that page",
  photo: "photo: a square WebP of this exact item",
} as const;
const NO_RATE = "china: the banks' yuan rate is not here yet; repeat this call in an hour";
// What each refusal means for the agent, in one plain sentence.
const CHINA_BLOCKED: Partial<Record<PublicationBlocker, string>> = {
  missing_price: NEEDS.china, missing_verified_source_cost: NEEDS.china, missing_source_cost: NEEDS.china,
  stale_availability: "china: look at the seller's page again and send a new screenshot",
  not_available: "china: the seller has no stock; send it again when it is back, or another seller's page",
};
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
  if (input.laklak !== undefined && input.china !== undefined) {
    return answer(ctx.origin, null, null, null, ["laklak, china: send one of them in a call; a product sold both ways takes two calls"]);
  }
  const listing = input.laklak === undefined ? null : laklakListing(input.laklak.url);
  if (input.laklak !== undefined && listing === null) fix.add("laklak: url must be a product page, for example https://laklak.tj/ru/products/123");
  const supplier = input.china === undefined ? null : supplierListing(input.china.url);
  if (input.china !== undefined && supplier === null) fix.add("china: url must be the full address of one product on 1688, Taobao, Tmall, JD or Pinduoduo, not a short link");
  const part = input.china === undefined ? "laklak" : "china";
  const listed = listing !== null ? (await db
    .prepare("SELECT o.sku_id, s.product_id FROM offers o JOIN skus s ON s.id = o.sku_id WHERE o.channel = 'laklak' AND o.destination_ref IN (?, ?, ?) ORDER BY o.id")
    .bind(...listingUrls(listing.number)).all<{ sku_id: string; product_id: string }>()).results
    : supplier !== null ? (await db
      .prepare("SELECT x.sku_id, s.product_id FROM supplier_sources x JOIN skus s ON s.id = x.sku_id WHERE x.provider = ? AND x.listing_ref = ? AND s.status = 'ACTIVE' ORDER BY x.id")
      .bind(supplier.provider, supplier.ref).all<{ sku_id: string; product_id: string }>()).results : [];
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
    fix.add(`${part}: this listing already belongs to product ${elsewhere.product_id}`);
    skuId = input.sku_id ?? null;
  }

  // 2. Texts, category and tags.
  let product = await loadProduct(db, productId === null ? { slug: input.text?.slug ?? "" } : { id: productId });
  if (productId !== null && product === null) throw new Refused("not_found");
  if (input.take_off_sale !== undefined) {
    const alone = [input.text, input.variant, input.variant_names, input.laklak, input.china, input.photo].every((part) => part === undefined) && input.publish !== true;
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
    if (input.laklak === undefined && input.china === undefined) fix.add(NEEDS.where);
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

  if (skuId !== null && input.variant_names !== undefined) {
    const problem = await saveNames(db, principal, { productId: product.id, skuId, names: input.variant_names, stepKey, now });
    if (problem !== null) fix.add(problem);
  }

  // 4. What the page shows. Without a page the call goes on with the offer
  // the variant has, LakLak first.
  const page = input.laklak ?? input.china, url = listing?.url ?? supplier?.url;
  let channel: Channel = part, offer = skuId === null ? null : await loadOffer(db, skuId, part);
  if (page === undefined && offer === null && skuId !== null) {
    offer = await loadOffer(db, skuId, "china");
    if (offer !== null) channel = "china";
  }
  let jumped = false;
  if (skuId !== null && page !== undefined && url !== undefined && elsewhere === undefined) {
    if (offer === null) {
      settled(await createOffer(db, principal, { key: await stepKey(channel === "laklak" ? "offer" : "offer_china", skuId, 0), skuId, channel, now }));
      offer = await loadOffer(db, skuId, channel);
    }
    const problem = supplier === null || input.china === undefined ? null
      : await saveSupplier(db, principal, { skuId, supplier, seen: input.china, stepKey, now });
    if (problem !== null) fix.add(problem);
    else if (offer !== null) {
      const rate = input.china === undefined ? null : await yuanRate(db, now);
      if (input.china !== undefined && rate === null) fix.add(NO_RATE);
      const seen = await observeListing(db, principal, {
        key: await stepKey("listing", offer.id, offer.revision), offer, product, channel, url, now,
        seen: { evidence_id: page.evidence_id, in_stock: page.in_stock, qty: page.qty,
          price: input.laklak !== undefined ? Math.round(input.laklak.price_tjs * 100)
            : rate === null || input.china === undefined ? offer.price_tjs_minor : aboutTjs(input.china.price_cny, rate) },
      });
      if (seen === "screenshot_missing") fix.add(`${part}: evidence_id must be a screenshot you uploaded`);
      if (seen === "screenshot_old") fix.add(`${part}: this screenshot is older than the last check, take a new one`);
      jumped = typeof seen === "object";
      if (typeof seen === "object") owner.add(`The price moved from ${seen.from} to ${seen.to} somoni, so the product left the website. If it is right, the owner publishes it again.`);
      offer = await loadOffer(db, skuId, channel);
    }
  }

  // 5. The photo, approved here whether it is the owner's or the seller's (owner, 2026-12-29).
  if (skuId !== null && input.photo !== undefined) {
    const photo = await savePhoto(db, principal, ctx.media, { skuId, photo: input.photo, stepKey, now });
    if (photo === "missing") fix.add("photo: evidence_id must be a photo you uploaded");
    if (photo === "not_square") fix.add("photo: send it as a square WebP, 480-2048 px, up to 1.5 MB");
  }

  // 6. The website.
  if (offer === null) {
    if (page === undefined) fix.add(NEEDS.where);
    if (input.photo === undefined && (skuId === null || (await listPublicSkuMedia(db, skuId)).length === 0)) fix.add(NEEDS.photo);
  } else if (offer.status !== "PUBLISHED") {
    const publish = input.publish !== false && fix.size === 0;
    const r = await publishWebsiteOffer(db, principal, {
      key: await stepKey("publish", offer.id, offer.revision), offerId: offer.id, expectedRevision: offer.revision,
      pricePolicy: createD1PricePolicy(db), now, ...(publish ? {} : { dryRun: true }),
    });
    if (r.outcome === "blocked" || r.outcome === "dry_run") {
      for (const code of r.evaluation.blockers) {
        if (code === "missing_price" && channel === "china" && fix.has(NO_RATE)) continue;
        else if (BLOCKED[code]?.owner !== undefined) { if (code !== "removed_by_owner" || !jumped) owner.add(BLOCKED[code].owner); }
        else if (code !== "stale_availability" || !r.evaluation.blockers.includes("missing_price")) fix.add((channel === "china" ? CHINA_BLOCKED[code] : undefined) ?? BLOCKED[code]?.fix ?? code);
      }
    } else if (r.outcome !== "published" && r.outcome !== "replayed") throw new Refused(r.outcome);
    offer = skuId === null ? null : await loadOffer(db, skuId, channel);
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

const loadOffer = (db: D1Database, skuId: string, channel: Channel) => db
  .prepare(`SELECT id, revision, channel, ${OFFER_MATERIAL_COLUMNS.join(", ")} FROM offers WHERE sku_id = ? AND channel = ?`)
  .bind(skuId, channel).first<OfferRow>();

const material = (offer: OfferRow) => Object.fromEntries(OFFER_MATERIAL_COLUMNS.map((c) => [c, offer[c]])) as OfferMaterial;

// The variant's short names for buyers. null when they are saved, otherwise
// what to put right.
async function saveNames(db: D1Database, principal: Principal, i: {
  productId: string; skuId: string; names: VariantNames; stepKey: (step: string, target: string, revision: number) => Promise<string>; now: Date;
}): Promise<string | null> {
  const variants = (await db.prepare("SELECT id, revision, variant_attributes, variant_names FROM skus WHERE product_id = ? AND status = 'ACTIVE' ORDER BY id")
    .bind(i.productId).all<{ id: string; revision: number; variant_attributes: string; variant_names: string | null }>()).results
    .map((v) => ({ ...v, attributes: JSON.parse(v.variant_attributes) as Record<string, string>, names: JSON.parse(v.variant_names ?? "{}") as VariantNames }));
  const own = variants.find((v) => v.id === i.skuId);
  if (own === undefined) throw new Refused("not_found");
  const given = Object.entries(i.names).sort(([a], [b]) => (a < b ? -1 : 1));
  for (const [attribute, name] of given) {
    if (!Object.hasOwn(own.attributes, attribute)) return `variant_names: this variant has no ${attribute}, only ${Object.keys(own.attributes).join(", ") || "its pack"}`;
    const [wrong] = listingTextProblems({ titleTj: name.tj, titleRu: name.ru, descriptionTj: name.tj, descriptionRu: name.ru });
    if (wrong !== undefined) return BLOCKED[wrong]?.fix?.replace(/^text/, "variant_names") ?? wrong;
    // Two choices that read the same cannot be told apart.
    const twin = variants.find((v) => {
      const value = v.attributes[attribute];
      if (value === undefined || value === own.attributes[attribute]) return false;
      return (["tj", "ru"] as const).some((lang) => (v.names[attribute]?.[lang] ?? value).toLowerCase() === name[lang].toLowerCase());
    });
    if (twin !== undefined) return `variant_names: buyers already read this name for another choice, sku ${twin.id}`;
  }
  const names = given.length === 0 ? null : JSON.stringify(Object.fromEntries(given));
  if (names !== own.variant_names) {
    settled(await editSkuNames(db, principal, { key: await i.stepKey("names", own.id, own.revision), skuId: own.id, expectedRevision: own.revision, names, now: i.now }));
  }
  return null;
}

async function ownImage(db: D1Database, principal: Principal, id: string) {
  const ev = await loadEvidence(db, id);
  return ev !== null && ev.content_type.startsWith("image/") && await canReadEvidence(db, ev, principal) ? ev : null;
}

// The newest yuan rate, in millionths of a somoni.
const yuanRate = async (db: D1Database, now: Date) => (await db
  .prepare("SELECT rate_micros FROM fx_rates WHERE base_currency = 'CNY' AND quote_currency = 'TJS' AND observed_at <= ? AND observed_at > ? ORDER BY observed_at DESC, id DESC LIMIT 1")
  .bind(now.toISOString(), new Date(now.getTime() - CHINA_LIFE_MS).toISOString()).first<{ rate_micros: number }>())?.rate_micros ?? null;
// An approximate price has no small change.
const aboutTjs = (cny: number, rate: number) => Math.ceil(convertToTjsMinor(Math.round(cny * 100), rate) / 100) * 100;

// Keeps which page in China the variant comes from, for the orders that follow.
// null when it is saved, otherwise what to put right.
async function saveSupplier(db: D1Database, principal: Principal, i: {
  skuId: string; supplier: { provider: string; ref: string; url: string }; seen: NonNullable<SaveProductRequest["china"]>;
  stepKey: (step: string, target: string, revision: number) => Promise<string>; now: Date;
}): Promise<string | null> {
  const { skuId, supplier, seen, now } = i;
  const ev = await ownImage(db, principal, seen.evidence_id);
  if (ev === null || (ev.kind !== "listing_capture" && ev.kind !== "supplier_document")) return "china: evidence_id must be a screenshot you uploaded, listing_capture or supplier_document";
  const sku = await db.prepare("SELECT variant_key, variant_attributes, pack_qty FROM skus WHERE id = ?").bind(skuId)
    .first<{ variant_key: string; variant_attributes: string; pack_qty: number }>();
  if (sku === null) throw new Refused("not_found");
  const variantRef = sku.variant_key.length <= SOURCE_LIMITS.refLength ? sku.variant_key : (await digestToken(sku.variant_key)).slice(0, 64);
  const old = await db.prepare(`SELECT id, sku_id, revision, status, evidence_ref, observed_at, source_price_minor, availability_state, source_qty
    FROM supplier_sources WHERE provider = ? AND listing_ref = ? AND exact_variant_ref = ?`).bind(supplier.provider, supplier.ref, variantRef)
    .first<{ id: string; sku_id: string; revision: number; status: string; evidence_ref: string | null; observed_at: string | null; source_price_minor: number | null; availability_state: string; source_qty: number | null }>();
  if (old !== null && old.sku_id !== skuId) return `china: this page already belongs to sku ${old.sku_id}`;
  if (old !== null && old.status !== "ACTIVE") return "china: this seller's page was closed before; send another seller's page";
  const inStock = seen.in_stock && seen.qty !== 0, qty = inStock ? seen.qty ?? null : 0, price = Math.round(seen.price_cny * 100);
  if (old !== null && old.evidence_ref === ev.id && old.source_price_minor === price && old.source_qty === qty &&
    old.availability_state === (inStock ? "in_stock" : "out_of_stock")) return null;
  const observedAt = new Date(ev.created_at);
  if (now.getTime() - observedAt.getTime() >= CHINA_LIFE_MS || (old?.observed_at != null && observedAt.toISOString() < old.observed_at)) {
    return "china: this screenshot is older than the last check, take a new one";
  }
  const facts = {
    packQty: sku.pack_qty, attributes: JSON.parse(sku.variant_attributes) as Record<string, string>, now,
    terms: { verifiedUrl: supplier.url, originCountry: "CN", priceMinor: price, priceBasis: "normal_payable" as const, currency: "CNY",
      availability: inStock ? "in_stock" as const : "out_of_stock" as const, qty },
    observation: { evidenceRef: ev.id, observedAt, expiresAt: new Date(observedAt.getTime() + CHINA_LIFE_MS) },
  };
  settled(old === null
    ? await attachSource(db, principal, { ...facts, key: await i.stepKey("seller", `${skuId}:${supplier.provider}:${supplier.ref}`, 0), skuId, provider: supplier.provider, listingRef: supplier.ref, exactVariantRef: variantRef })
    : await observeSource(db, principal, { ...facts, key: await i.stepKey("seller", old.id, old.revision), sourceId: old.id, expectedRevision: old.revision }));
  return null;
}

// Saves price and stock as the screenshot shows them. The facts count from the
// moment the screenshot arrived. A published price that moved too far is saved
// too, but the offer leaves the website until the owner puts it back, or until
// the price proves to have been misread and is near the old one again.
async function observeListing(db: D1Database, principal: Principal, i: {
  key: string; offer: OfferRow; product: ProductRow; channel: Channel; url: string; now: Date;
  seen: { evidence_id: string; price: number | null; in_stock: boolean; qty: number | undefined };
}): Promise<"saved" | "same" | "screenshot_missing" | "screenshot_old" | { from: number; to: number }> {
  const { offer, seen } = i, { price } = seen, china = i.channel === "china";
  const ev = await ownImage(db, principal, seen.evidence_id);
  if (ev === null) return "screenshot_missing";
  const inStock = seen.in_stock && seen.qty !== 0;
  const observedAt = new Date(ev.created_at).toISOString();
  const before = material(offer);
  const old = offer.price_tjs_minor;
  const known = offer.status === "PUBLISHED" ? old : await priceBeforeJump(db, offer);
  const far = known !== null && known > 0 && price !== null && Math.abs(price - known) * 100 > known * PRICE_JUMP_PERCENT;
  const held = offer.status === "PUBLISHED" && far, corrected = offer.status === "UNPUBLISHED" && known !== null && !far;
  const after: OfferMaterial = {
    ...before, price_tjs_minor: price, availability_state: inStock ? "in_stock" : "out_of_stock", available_qty: inStock ? seen.qty ?? null : 0,
    observed_at: observedAt, expires_at: new Date(Date.parse(observedAt) + (china ? CHINA_LIFE_MS : SOURCE_LIMITS.defaultTtlMs)).toISOString(),
    // The seller in China is not shown to buyers.
    ...(china ? { eta_min_days: CHINA_DAYS.min, eta_max_days: CHINA_DAYS.max } : { destination_ref: i.url }),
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
    summary: `${somoni(known)} эди, ${china ? "Хитойда" : "LakLak’да"} энди ${somoni(price)}. Товар сайтдан вақтинча олинди. Нарх тўғри бўлса, уни очиб, қайта нашр қилинг.`,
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
  const { product } = i;
  const offers = (await db
    .prepare(`SELECT o.sku_id, o.id, o.revision, o.channel, ${OFFER_MATERIAL_COLUMNS.map((c) => `o.${c}`).join(", ")} FROM offers o JOIN skus s ON s.id = o.sku_id
      WHERE s.product_id = ? AND s.status = 'ACTIVE' ORDER BY o.channel DESC, o.id`)
    .bind(product.id).all<OfferRow & { sku_id: string }>()).results.filter((o) => i.skuId === null || o.sku_id === i.skuId);
  // On sale now, or off only until its price proves to have been misread.
  const mayReturn = await Promise.all(offers.map((o) => priceBeforeJump(db, o)));
  const open = offers.filter((o, n) => o.status === "PUBLISHED" || typeof mayReturn[n] === "number");
  const variants = [...new Set(open.map((o) => o.sku_id))];
  if (variants.length > 1) {
    const { url, on_website } = answer(i.origin, product, null, open.find((o) => o.status === "PUBLISHED") ?? null, []);
    const which = `sku_id: nothing was taken off; several variants are on sale, send one call for each the owner named: ${variants.join(", ")}`;
    return { ...answer(i.origin, product, null, null, [which]), url, on_website };
  }
  if (open.length === 0) {
    const only = offers.length === 1 ? offers[0] : undefined;
    return answer(i.origin, product, only?.sku_id ?? i.skuId, only ?? null, [], offers.some((o) => o.status === "UNPUBLISHED") ? [OWNER_PUTS_BACK] : []);
  }

  // LakLak and the order from China are two offers of one variant: both go.
  for (const offer of open) {
    if (await takeOfferOff(db, principal, offer, i)) continue;
    return answer(i.origin, product, offer.sku_id, offer, [
      `take_off_sale: ${String(AGENT_DAILY_TAKE_OFFS)} products were already taken off today; the owner can take it off in the admin panel, or repeat this call tomorrow`,
    ]);
  }
  const { sku_id, channel } = open[0] as OfferRow & { sku_id: string };
  return answer(i.origin, product, sku_id, await loadOffer(db, sku_id, channel), [], [OWNER_PUTS_BACK]);
}

// false when the day's number is used up.
async function takeOfferOff(db: D1Database, principal: Principal, offer: OfferRow, i: {
  product: ProductRow; reason: string; now: Date; stepKey: (step: string, target: string, revision: number) => Promise<string>;
}): Promise<boolean> {
  const { product, reason, now } = i;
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
      return true;
    } catch (err) {
      if (!dayNumberTaken(err)) throw err;
    }
  }
  return false;
}

async function savePhoto(db: D1Database, principal: Principal, media: R2Bucket, i: {
  skuId: string; photo: NonNullable<SaveProductRequest["photo"]>; stepKey: (step: string, target: string, revision: number) => Promise<string>; now: Date;
}): Promise<"saved" | "missing" | "not_square"> {
  const { photo, skuId } = i;
  const ev = await ownImage(db, principal, photo.evidence_id);
  if (ev === null) return "missing";
  const find = () => db.prepare("SELECT id, revision, status, rights_note FROM sku_media WHERE sku_id = ? AND evidence_id = ?").bind(skuId, ev.id)
    .first<{ id: string; revision: number; status: string; rights_note: string | null }>();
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
  if (row === null || row.status !== "PENDING") return "saved";
  const r = await reviewSkuMedia(db, media, principal, {
    key: await i.stepKey("photo_ok", row.id, row.revision), mediaId: row.id, expectedRevision: row.revision,
    rightsState: row.rights_note === PHOTO_FROM.supplier ? "VERIFIED_SUPPLIER_LICENSE" : "VERIFIED_OWNED", accuracyState: "APPROVED", altTj: photo.alt_tj, altRu: photo.alt_ru, now: i.now,
  });
  // The one thing left to refuse here is the picture itself.
  if (r.outcome === "invalid_request") return "not_square";
  if (r.outcome === "forbidden") return "saved";
  settled(r);
  return "saved";
}
