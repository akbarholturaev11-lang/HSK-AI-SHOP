// S13.02b. The catalog half of the agent tools. REST and Remote MCP validate
// with the same schemas and run the same command, so an agent that only
// speaks MCP can carry an intake from the link to the offer.
import { z } from "zod";
import {
  availabilityStateSchema,
  bindSkuMediaRequestSchema,
  createOfferRequestSchema,
  mcpCatalogDraftArgsSchema,
  publishWebsiteOfferRequestSchema,
  operationKeySchema,
  resumeIntakeRequestSchema,
  scheduleSourceChecksRequestSchema,
  submitIntakeRequestSchema,
  variantNamesSchema,
} from "./api";

const id = (prefix: string) => z.string().min(1).max(64).describe(`${prefix}_…`);
const none = z.object({}).strict();

export const sourceTermsSchema = z.object({
  verified_url: z.string().min(1).max(2048),
  origin_country: z.string().regex(/^[A-Z]{2}$/),
  origin_region: z.string().max(64).nullable().optional(),
  price_minor: z.number().int().min(1).max(100_000_000).nullable().optional(),
  price_basis: z.enum(["normal_payable", "listing_minimum", "discounted_only", "reference_unverified"]).optional(),
  temporary_coupon_price_minor: z.number().int().min(1).max(100_000_000).nullable().optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).nullable().optional(),
  moq: z.number().int().min(1).max(1_000_000).nullable().optional(),
  availability: availabilityStateSchema.optional(),
  qty: z.number().int().min(0).max(1_000_000).nullable().optional(),
  weight_g: z.number().int().min(1).max(100_000).nullable().optional(),
  dimensions: z.object({ l_mm: z.number().int().min(1), w_mm: z.number().int().min(1), h_mm: z.number().int().min(1) }).strict().nullable().optional(),
  quality_notes: z.string().max(500).nullable().optional(),
}).strict();

export const observeSourceRequestSchema = z.object({
  expected_revision: z.number().int().min(1),
  pack_qty: z.number().int().min(1).max(10_000),
  attributes: z.record(z.string().regex(/^[a-z][a-z0-9_]{0,31}$/), z.string().min(1).max(64)),
  terms: sourceTermsSchema,
  evidence_id: id("ev"),
  observed_at: z.iso.datetime(),
  expires_at: z.iso.datetime().optional(),
}).strict();

// The one call that takes a product to the website and keeps it right: one sold
// on LakLak, or one the Shop buys in China for the customer.
// Every part is optional: an agent sends what it knows, the server saves what
// is right and answers what is missing. The listing link names the product, so
// a price or stock change needs no ids.
export const saveProductRequestSchema = z.object({
  product_id: id("prd").optional(),
  sku_id: id("sku").optional().describe("only when one listing has several variants"),
  text: z.object({
    slug: z.string().min(2).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional().describe("web address of a new product; it never changes later"),
    title_tj: z.string().trim().min(1).max(160),
    title_ru: z.string().trim().min(1).max(160),
    description_tj: z.string().trim().min(1).max(4000),
    description_ru: z.string().trim().min(1).max(4000),
    categories: z.array(z.string().max(48)).min(1).max(8),
    tags: z.array(z.string().min(1).max(32)).max(20).optional(),
  }).strict().optional(),
  variant: z.object({
    pack_qty: z.number().int().min(1).max(10_000).describe("pieces in one pack, as the listing says"),
    attributes: z.record(z.string().regex(/^[a-z][a-z0-9_]{0,31}$/), z.string().min(1).max(64)).default({}).describe("what makes this variant exact, buyers read the value, so in Russian: {\"color\":\"красный\"}"),
  }).strict().optional().describe("for a new product or variant"),
  variant_names: variantNamesSchema.optional().describe("short names buyers read in place of long attribute values, up to 40 characters, by attribute: {\"color\":{\"tj\":\"сурх\",\"ru\":\"красный\"}}. For a variant that exists send sku_id. The same name for the same choice in every pack. {} shows the values again"),
  laklak: z.object({
    url: z.string().min(1).max(2048).describe("product page on laklak.tj"),
    price_tjs: z.number().min(0.01).max(1_000_000).describe("somoni, as shown: 45.5"),
    in_stock: z.boolean(),
    qty: z.number().int().min(0).max(1_000_000).optional().describe("only when the page shows it"),
    evidence_id: id("ev").describe("new screenshot of the page"),
  }).strict().optional(),
  china: z.object({
    url: z.string().min(1).max(2048).describe("the seller's product page on 1688, Taobao, Tmall, JD or Pinduoduo"),
    price_cny: z.number().min(0.01).max(1_000_000).describe("yuan for the whole pack, the normal price without a coupon: 12.5"),
    in_stock: z.boolean(),
    qty: z.number().int().min(0).max(1_000_000).optional().describe("only when the page shows it"),
    evidence_id: id("ev").describe("new screenshot of the page"),
  }).strict().optional().describe("goods the Shop buys in China for the customer; the server works out the approximate price in somoni"),
  photo: z.object({
    evidence_id: id("ev").describe("square WebP, 480-2048 px, up to 1.5 MB"),
    from: z.enum(["owner", "supplier"]).describe("owner: the owner gave it or it is in the owner's own listing; supplier: from the seller's page. Both go live without waiting"),
    alt_tj: z.string().trim().min(1).max(240),
    alt_ru: z.string().trim().min(1).max(240),
  }).strict().optional().describe("it must show this exact item"),
  publish: z.boolean().optional().describe("false keeps it private"),
  take_off_sale: z.object({
    reason: z.string().trim().min(3).max(160).describe("why, in the owner's words; the owner reads it in the notice"),
  }).strict().optional().describe("only when the owner asks: takes the product off the website. Send it with product_id or sku_id and nothing else. Only the owner puts it back"),
}).strict();
export type SaveProductRequest = z.infer<typeof saveProductRequestSchema>;

// to_fix: what the agent sends next. waits_for_owner: what only the owner does.
export interface SavedProduct {
  product_id: string | null;
  sku_id: string | null;
  offer_id: string | null;
  url: string | null;
  on_website: boolean;
  price_tjs: number | null;
  check_again_by: string | null;
  to_fix: string[];
  waits_for_owner: string[];
}

// One order from China (panel plan, task 4.1): the price before the owner sends
// it, and the shipment after the owner bought the goods.
const orderRef = z.string().regex(/^HSK-[A-Z0-9-]{4,28}$/).describe("HSK-…");
export const saveOrderRequestSchema = z.object({
  order_ref: orderRef,
  quote: z.object({
    source_url: z.url({ protocol: /^https$/ }).min(8).max(500).describe("the supplier's page"),
    exact_variant: z.string().trim().min(1).max(240).describe("the exact choice on that page: colour, size, set"),
    unit_cost: z.number().min(0.01).max(1_000_000).describe("normal price of one piece, as shown: 12.5"),
    currency: z.enum(["CNY", "USD", "TJS"]),
    available_qty: z.number().int().min(1).max(1_000_000),
    parcel_grams: z.number().int().min(1).max(1_000_000).optional().describe("weight of the whole parcel, when the page says it"),
    parcel_cm3: z.number().int().min(1).max(100_000_000).optional(),
    service_fee_tjs: z.number().min(0).max(1_000_000).describe("the Shop's fee as the owner told you, in somoni"),
    evidence_id: id("ev").describe("new screenshot of the page, kind supplier_document"),
  }).strict().optional().describe("todo quote: the owner sees it and sends it to the buyer"),
  cargo: z.object({
    stage: z.enum(["accepted", "dispatched", "arrived", "warehouse"]).describe("accepted: at the carrier in China; dispatched: on the way; arrived: in Tajikistan; warehouse: at the pick-up warehouse"),
    at: z.iso.datetime().describe("when it really happened, UTC"),
    evidence_id: id("ev").describe("the carrier's page or receipt, kind delivery_proof"),
    batch_code: z.string().trim().min(2).max(80).optional().describe("the carrier's batch, when goods travel together"),
    tracking_code: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9 ._-]{1,79}$/).optional().describe("only a code the carrier gave"),
    eta_at: z.iso.datetime().optional(),
  }).strict().optional().describe("todo cargo: only what the carrier shows"),
}).strict();
export type SaveOrderRequest = z.infer<typeof saveOrderRequestSchema>;

// Organic social post to the accounts the owner named (panel plan, task 4.3).
// Price and stock are checked when queued and checked again right before posting.
export const savePostRequestSchema = z.object({
  product_id: id("prd"),
  offer_id: id("ofr").optional().describe("specific offer whose price and stock the post matches; omit when the product has one live offer"),
  locale: z.enum(["tg", "ru"]).describe("tg for Tajik, ru for Russian"),
  headline: z.string().trim().min(1).max(160),
  body_copy: z.string().trim().min(1).max(2000),
  destination_ids: z.array(id("dst")).min(1).max(4).optional().describe("named social accounts from post_list; omit to queue for all enabled accounts"),
  media_ids: z.array(id("med")).max(6).optional().describe("approved product photos (med_…); omit to reuse the SKU's approved photos"),
  public_link_id: id("lnk").optional().describe("optional active tracked link"),
  scheduled_for: z.iso.datetime().optional().describe("optional future UTC time to post; omit to post on the next turn"),
}).strict();
export type SavePostRequest = z.infer<typeof savePostRequestSchema>;

// write: the call carries an operation key (Idempotency-Key on REST).
export const CATALOG_COMMANDS = {
  "product.list": { write: false, args: none },
  "product.get": { write: false, args: z.object({ product_id: id("prd") }).strict() },
  "product.save": { write: true, args: saveProductRequestSchema },
  "order.list": { write: false, args: none },
  "order.get": { write: false, args: z.object({ order_ref: orderRef }).strict() },
  "order.save": { write: true, args: saveOrderRequestSchema },
  "post.list": { write: false, args: none },
  "post.save": { write: true, args: savePostRequestSchema },
  "product.draft": { write: true, args: mcpCatalogDraftArgsSchema.omit({ operation_key: true }).strict() },
  "offer.create": { write: true, args: createOfferRequestSchema },
  "offer.preview": { write: false, args: z.object({ offer_id: id("ofr") }).strict() },
  "offer.publish": { write: true, args: publishWebsiteOfferRequestSchema.extend({ offer_id: id("ofr") }).strict() },
  "intake.search": { write: false, args: z.object({ q: z.string().max(160).optional() }).strict() },
  "intake.list": { write: false, args: none },
  "intake.get": { write: false, args: z.object({ job_id: id("job") }).strict() },
  "intake.submit": { write: true, args: submitIntakeRequestSchema },
  "intake.resume": { write: true, args: resumeIntakeRequestSchema.extend({ job_id: id("job") }).strict() },
  "media.list": { write: false, args: z.object({ sku_id: id("sku") }).strict() },
  "media.bind": { write: true, args: bindSkuMediaRequestSchema },
  "source.get": { write: false, args: z.object({ source_id: id("src") }).strict() },
  "source.observe": { write: true, args: observeSourceRequestSchema.extend({ source_id: id("src") }).strict() },
  "source.schedule_checks": { write: true, args: scheduleSourceChecksRequestSchema },
  "source.cost": { write: false, args: z.object({ sku_id: id("sku"), quantity: z.number().int().min(1).max(9_999_999).optional(), currency: z.string().max(3).optional() }).strict() },
} as const;
export type CatalogCommandName = keyof typeof CATALOG_COMMANDS;
export type CatalogCommandArgs<N extends CatalogCommandName> = z.infer<(typeof CATALOG_COMMANDS)[N]["args"]>;

export const MCP_CATALOG_TOOLS: Record<string, { command: CatalogCommandName; description: string }> = {
  catalog_list_products: { command: "product.list", description: "List Shop products. Look here before creating one." },
  catalog_get_product: { command: "product.get", description: "Read one product with its variants (SKU), offers and supplier sources with price, stock and freshness." },
  product_save: { command: "product.save", description: "Put a product on the Shop website, sold on LakLak (laklak) or bought in China for the customer (china), correct its text, price or stock, add a photo, or give a variant short names for buyers (variant_names). Send only the parts you know or change; for a price or stock change the laklak or china part is enough. The server saves what is right, publishes when nothing is missing, and answers to_fix (send it next) and waits_for_owner (tell the owner). When the owner asks to take a product off sale, send only product_id and take_off_sale with the reason; only the owner puts it back. Never guess a value." },
  order_list: { command: "order.list", description: "China orders that wait for you. todo quote: find the goods and prepare the price. todo cargo: the owner bought them, record where the parcel is." },
  order_get: { command: "order.get", description: "Read one China order: what the buyer wants, photo ids for evidence_view, the prepared price, what was bought and where the parcel is. It never shows who the buyer is." },
  order_save: { command: "order.save", description: "Save one part of a China order. quote: the supplier's price; the server adds the owner's exchange rate, and only the owner sends it to the buyer. cargo: one step of the parcel with the carrier's proof. Send one part per call." },
  post_list: { command: "post.list", description: "List the social accounts the owner named for organic posts and recent posts with their state (QUEUED, PUBLISHED, HELD, BLOCKED)." },
  post_save: { command: "post.save", description: "Queue one organic social post for a published Shop product to the accounts the owner named. Price and stock are checked now and again right before posting; out-of-stock or changed-price posts are held automatically. Stays off until social posting is enabled and accounts are named." },
  catalog_create_product_draft: { command: "product.draft", description: "Create a private educational product draft after checking the Shop catalog. Does not verify a supplier, create an offer, or publish. Retry with the identical operation key and arguments." },
  catalog_create_offer: { command: "offer.create", description: "Create a private DRAFT offer for one SKU on one channel. The owner sets the LakLak price and stock." },
  catalog_preview_offer: { command: "offer.preview", description: "Read what would block this exact China or LakLak offer without changing products, reserving stock, sending notifications or publishing. A LakLak verification job targets this offer id." },
  catalog_publish_offer: { command: "offer.publish", description: "Put a prepared offer on the Shop website. The server checks price, margin, stock, photo and freshness again and refuses with the reasons. Call with dry_run true first." },
  intake_search_products: { command: "intake.search", description: "Find an existing product by name or code for an intake." },
  intake_list: { command: "intake.list", description: "List the 50 latest intakes with what each still misses." },
  intake_get: { command: "intake.get", description: "Read one intake: source link, photos, saved facts, missing_fields and blocker_code." },
  intake_submit: { command: "intake.submit", description: "Start an intake from a supplier link or uploaded photos. Never guess a price, pack or stock: leave unknown facts out, the intake keeps them as missing." },
  intake_resume: { command: "intake.resume", description: "Add verified facts to an intake. When nothing is missing the server makes the SKU, the DRAFT offer and the source, and finishes the job; otherwise the job is BLOCKED with the reason." },
  media_list: { command: "media.list", description: "List the photos of one SKU with their review state." },
  media_bind: { command: "media.bind", description: "Attach an uploaded photo to a SKU without putting it on the website; product_save does both." },
  source_get: { command: "source.get", description: "Read one supplier source with its link and exact variant, for example the target of a catalog.source_check job." },
  source_observe: { command: "source.observe", description: "Record what the supplier page shows now, with a screenshot as evidence. Give the full terms: a term left out becomes unknown. The variant must match exactly." },
  source_schedule_checks: { command: "source.schedule_checks", description: "Queue due 12/24-hour supplier checks and check expired published LakLak listings from offers even without a monitored supplier row. Repeating a check adds no second job." },
  source_cost: { command: "source.cost", description: "Read the lowest verified, still fresh supplier cost for a quantity of one SKU." },
};

// The right to finish routine work, and the tools product_save makes needless.
export const ROUTINE_SCOPE = "routine.work";
export const PRODUCT_SAVE_TOOL = "product_save";
// Tools that need the routine-work right.
export const ROUTINE_TOOLS: ReadonlySet<string> = new Set([PRODUCT_SAVE_TOOL, "order_list", "order_get", "order_save", "post_list", "post_save"]);
export const REPLACED_BY_PRODUCT_SAVE: ReadonlySet<string> = new Set(["catalog_create_product_draft", "catalog_create_offer", "catalog_publish_offer", "media_bind"]);

export function catalogToolArgs(command: CatalogCommandName) {
  const spec = CATALOG_COMMANDS[command];
  // No agent holds a social-publishing scope, so MCP does not offer the switch.
  const args = command === "offer.publish" ? CATALOG_COMMANDS["offer.publish"].args.omit({ dispatch_social: true }).strict() : spec.args;
  return spec.write ? z.object({ operation_key: operationKeySchema, ...args.shape }).strict() : args;
}

export function mcpCatalogToolList(): { name: string; description: string; inputSchema: Record<string, unknown> }[] {
  return Object.entries(MCP_CATALOG_TOOLS).map(([name, tool]) => {
    const inputSchema = z.toJSONSchema(catalogToolArgs(tool.command)) as Record<string, unknown>;
    delete inputSchema.$schema;
    return { name, description: tool.description, inputSchema };
  });
}

// A photo the agent has to look at, for a client that only speaks MCP. Larger
// files and uploads go over REST (docs/shop-catalog-agent-access.md).
export const MCP_EVIDENCE_TOOL = "evidence_view";
export const mcpEvidenceArgsSchema = z.object({ evidence_id: id("ev") }).strict();
export function mcpEvidenceTool() {
  const inputSchema = z.toJSONSchema(mcpEvidenceArgsSchema) as Record<string, unknown>;
  delete inputSchema.$schema;
  return { name: MCP_EVIDENCE_TOOL, description: "Look at a supplier photo linked to an intake or job in your scope, or one you uploaded. Images up to 3 MB.", inputSchema };
}

// Only for a remote (OAuth) connection; an API-key agent uploads over REST.
// ChatGPT fills `file` itself with a file from the conversation, as its
// "openai/fileParams" contract says; every other host leaves it out.
export const MCP_UPLOAD_TOOL = "evidence_upload";
export const mcpUploadArgsSchema = z.object({
  kind: z.enum(["listing_capture", "supplier_document", "delivery_proof"]).default("listing_capture"),
  file: z.object({
    download_url: z.string().min(1).max(4096),
    file_id: z.string().min(1).max(256),
    mime_type: z.string().optional(),
    file_name: z.string().optional(),
  }).optional(),
}).strict();
export function mcpUploadTool() {
  const inputSchema = z.toJSONSchema(mcpUploadArgsSchema, { io: "input" }) as Record<string, unknown>;
  delete inputSchema.$schema;
  return {
    name: MCP_UPLOAD_TOOL,
    description: "Add one photo, screenshot or PDF as private evidence and get its evidence_id. In ChatGPT pass the conversation file as `file`. Anywhere else call it without `file`: it answers a one-time address, valid 10 minutes, to send the file to from your own shell. JPEG, PNG, WebP or PDF up to 10 MB.",
    inputSchema,
    _meta: { "openai/fileParams": ["file"] },
  };
}
