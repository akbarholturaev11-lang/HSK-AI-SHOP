// Step 16.2: Owner HTTP routes for A07.3 marketing materials & authorized destinations.
import { OPERATION_KEY_HEADER, operationKeySchema } from "@hsk-ai-shop/shared";
import { directMarketingOwner, savePrivateMaterial } from "./owner-drafts";
import { Hono } from "hono";
import { z } from "zod";
import { fail, type AppEnv } from "../http";
import {
  createMarketingMaterial,
  listMarketingMaterials,
  listSocialDestinations,
  registerSocialDestination,
  updateMarketingMaterial,
  updateSocialDestination,
} from "./materials";
import {
  continuePublicationByOwner,
  listPublicationsForMaterial,
  queueMarketingPublication,
} from "./publish";
import { panelApproval } from "../auth/owner-guard";

const destinationBodySchema = z
  .object({
    platform: z.enum(["instagram", "telegram", "future_approved"]),
    provider: z.enum(["zernio", "telegram_channel", "instagram_graph"]),
    handle: z.string().min(2).max(80),
    external_account_ref: z.string().min(2).max(128),
    transactional_bot_ref: z.string().min(1).max(128).nullable().optional(),
    enabled: z.boolean().optional(),
    capability_state: z.enum(["UNVERIFIED", "VERIFIED", "PAUSED", "REVOKED"]).optional(),
  })
  .strict();

const destinationStateBodySchema = z
  .object({
    expected_revision: z.number().int().min(1),
    enabled: z.boolean().optional(),
    capability_state: z.enum(["UNVERIFIED", "VERIFIED", "PAUSED", "REVOKED"]).optional(),
  })
  .strict();

const materialBodySchema = z
  .object({
    creative_key: z.string().min(3).max(64),
    version: z.number().int().min(1).optional(),
    locale: z.enum(["tg", "ru"]),
    headline: z.string().min(1).max(160),
    body_copy: z.string().min(1).max(4000),
    media_refs: z.array(z.string().min(5).max(64)).max(10).default([]),
    products: z
      .array(
        z.object({
          product_id: z.string().min(5).max(64),
          sku_id: z.string().min(5).max(64).nullable().optional(),
          offer_id: z.string().min(5).max(64).nullable().optional(),
        }),
      )
      .min(1)
      .max(10),
    public_link_id: z.string().min(6).max(64).nullable().optional(),
    destination_id: z.string().min(6).max(64).nullable().optional(),
    is_voluntary_share: z.boolean().optional(),
    includes_customer_story: z.boolean().optional(),
    share_consent_evidence_ref: z.string().min(1).max(128).nullable().optional(),
    rights_evidence_ref: z.string().min(1).max(128).nullable().optional(),
  })
  .strict();

const updateMaterialSchema = z
  .object({
    expected_revision: z.number().int().min(1),
    headline: z.string().min(1).max(160).optional(),
    body_copy: z.string().min(1).max(4000).optional(),
    media_refs: z.array(z.string().min(5).max(64)).max(10).optional(),
    destination_id: z.string().min(6).max(64).nullable().optional(),
    public_link_id: z.string().min(6).max(64).nullable().optional(),
    share_consent_evidence_ref: z.string().min(1).max(128).nullable().optional(),
  })
  .strict();

export const ownerMarketing = new Hono<AppEnv>();

ownerMarketing.get("/private-drafts",async(c)=>{
  const p=c.get("principal");if(!directMarketingOwner(p))return fail(c,"forbidden");
  const [products,drafts]=await Promise.all([
    c.env.SHOP_DB.prepare("SELECT id,title_tj AS title FROM products WHERE scope='educational' AND status='PUBLISHED' ORDER BY title_tj,id LIMIT 81").all(),
    c.env.SHOP_DB.prepare("SELECT id,revision,locale,headline,body_copy FROM marketing_materials WHERE shop_private_draft=1 AND created_by=? AND state='DRAFT' ORDER BY updated_at DESC,id LIMIT 81")
      .bind(`owner:${p.ref}`).all(),
  ]);
  return c.json({products:products.results.slice(0,80),drafts:drafts.results.slice(0,80),more:products.results.length>80||drafts.results.length>80,
    transport_enabled:false},200,{"Cache-Control":"private, no-store"});
});
ownerMarketing.post("/private-drafts",async(c)=>{
  const key=operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));if(!key.success)return fail(c,"invalid_request");
  try{
    const r=await savePrivateMaterial(c.env.SHOP_DB,c.get("principal"),key.data,await c.req.json().catch(()=>null));
    if(r.outcome!=="saved")return fail(c,r.outcome);
    return c.json({id:r.id,revision:r.revision,published:false},200,{"Cache-Control":"private,no-store"});
  }catch(e:unknown){
    if(e instanceof Error&&e.message.includes("shop_private_material_product_not_eligible"))return fail(c,"state_conflict");
    throw e;
  }
});

ownerMarketing.get("/destinations", async (c) => {
  const list = await listSocialDestinations(c.env.SHOP_DB, c.get("principal"));
  if (list === null) return fail(c, "forbidden");
  return c.json({ destinations: list, posting_enabled: c.get("config").marketingPostsEnabled }, 200);
});

ownerMarketing.post("/destinations", async (c) => {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return fail(c, "invalid_request");
  }
  const parsed = destinationBodySchema.safeParse(raw);
  if (!parsed.success) return fail(c, "invalid_request");
  const d = parsed.data;
  const res = await registerSocialDestination(c.env.SHOP_DB, c.get("principal"), {
    platform: d.platform,
    provider: d.provider,
    handle: d.handle,
    externalAccountRef: d.external_account_ref,
    ...(d.transactional_bot_ref !== undefined ? { transactionalBotRef: d.transactional_bot_ref } : {}),
    ...(d.enabled !== undefined ? { enabled: d.enabled } : {}),
    ...(d.capability_state !== undefined ? { capabilityState: d.capability_state } : {}),
  });
  if (res.outcome === "created") return c.json({ destination: res.destination }, 201);
  if (res.outcome === "forbidden") return fail(c, "forbidden");
  if (res.outcome === "duplicate" || res.outcome === "transactional_bot_collision") return fail(c, "state_conflict");
  return fail(c, "invalid_request");
});

ownerMarketing.post("/destinations/:id/state", async (c) => {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return fail(c, "invalid_request");
  }
  const parsed = destinationStateBodySchema.safeParse(raw);
  if (!parsed.success) return fail(c, "invalid_request");
  const d = parsed.data;
  const id = c.req.param("id");
  if ((d.enabled === true || d.capability_state === "VERIFIED") && !(await panelApproval(c, "marketing.publish", id, d))) {
    return fail(c, "step_up_required");
  }
  const res = await updateSocialDestination(c.env.SHOP_DB, c.get("principal"), {
    destinationId: id,
    expectedRevision: d.expected_revision,
    ...(d.enabled !== undefined ? { enabled: d.enabled } : {}),
    ...(d.capability_state !== undefined ? { capabilityState: d.capability_state } : {}),
  });
  if (res.outcome === "updated") return c.json({ destination: res.destination }, 200);
  if (res.outcome === "forbidden") return fail(c, "forbidden");
  if (res.outcome === "not_found") return fail(c, "not_found");
  if (res.outcome === "conflict") return fail(c, "revision_conflict");
  return fail(c, "invalid_request");
});

ownerMarketing.get("/materials", async (c) => {
  const list = await listMarketingMaterials(c.env.SHOP_DB, c.get("principal"));
  if (list === null) return fail(c, "forbidden");
  return c.json({ materials: list }, 200);
});

ownerMarketing.post("/materials", async (c) => {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return fail(c, "invalid_request");
  }
  const parsed = materialBodySchema.safeParse(raw);
  if (!parsed.success) return fail(c, "invalid_request");
  const d = parsed.data;
  const res = await createMarketingMaterial(c.env.SHOP_DB, c.get("principal"), {
    creativeKey: d.creative_key,
    ...(d.version !== undefined ? { version: d.version } : {}),
    locale: d.locale,
    headline: d.headline,
    bodyCopy: d.body_copy,
    mediaRefs: d.media_refs,
    products: d.products.map((p) => ({
      productId: p.product_id,
      ...(p.sku_id !== undefined ? { skuId: p.sku_id } : {}),
      ...(p.offer_id !== undefined ? { offerId: p.offer_id } : {}),
    })),
    ...(d.public_link_id !== undefined ? { publicLinkId: d.public_link_id } : {}),
    ...(d.destination_id !== undefined ? { destinationId: d.destination_id } : {}),
    ...(d.is_voluntary_share !== undefined ? { isVoluntaryShare: d.is_voluntary_share } : {}),
    ...(d.includes_customer_story !== undefined ? { includesCustomerStory: d.includes_customer_story } : {}),
    ...(d.share_consent_evidence_ref !== undefined
      ? { shareConsentEvidenceRef: d.share_consent_evidence_ref }
      : {}),
    ...(d.rights_evidence_ref !== undefined ? { rightsEvidenceRef: d.rights_evidence_ref } : {}),
  });
  if (res.outcome === "created") return c.json({ material: res.material }, 201);
  if (res.outcome === "forbidden") return fail(c, "forbidden");
  if (res.outcome === "duplicate") return fail(c, "state_conflict");
  if (res.outcome === "not_found") return fail(c, "not_found");
  return fail(c, "invalid_request");
});

ownerMarketing.patch("/materials/:id", async (c) => {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return fail(c, "invalid_request");
  }
  const parsed = updateMaterialSchema.safeParse(raw);
  if (!parsed.success) return fail(c, "invalid_request");
  const d = parsed.data;
  const res = await updateMarketingMaterial(c.env.SHOP_DB, c.get("principal"), {
    materialId: c.req.param("id"),
    expectedRevision: d.expected_revision,
    ...(d.headline !== undefined ? { headline: d.headline } : {}),
    ...(d.body_copy !== undefined ? { bodyCopy: d.body_copy } : {}),
    ...(d.media_refs !== undefined ? { mediaRefs: d.media_refs } : {}),
    ...(d.destination_id !== undefined ? { destinationId: d.destination_id } : {}),
    ...(d.public_link_id !== undefined ? { publicLinkId: d.public_link_id } : {}),
    ...(d.share_consent_evidence_ref !== undefined
      ? { shareConsentEvidenceRef: d.share_consent_evidence_ref }
      : {}),
  });
  if (res.outcome === "updated") return c.json({ material: res.material }, 200);
  if (res.outcome === "forbidden") return fail(c, "forbidden");
  if (res.outcome === "not_found") return fail(c, "not_found");
  if (res.outcome === "conflict") return fail(c, "revision_conflict");
  if (res.outcome === "immutable_published") return fail(c, "state_conflict");
  return fail(c, "invalid_request");
});

const queuePublicationSchema = z
  .object({
    material_id: z.string().min(6).max(64),
    destination_ids: z.array(z.string().min(6).max(64)).min(1).max(10),
    scheduled_for: z.string().datetime().nullable().optional(),
    operation_key: z.string().min(16).max(128).optional(),
  })
  .strict();

const continuePublicationSchema = z
  .object({
    action: z.enum(["reconcile_confirmed", "resume_held", "cancel"]),
    zernio_receipt_ref: z.string().min(1).max(128).optional(),
    external_post_id: z.string().min(1).max(128).optional(),
    external_post_url: z.string().url().max(256).nullable().optional(),
  })
  .strict();

ownerMarketing.post("/publications", async (c) => {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return fail(c, "invalid_request");
  }
  const parsed = queuePublicationSchema.safeParse(raw);
  if (!parsed.success) return fail(c, "invalid_request");
  const d = parsed.data;
  if (!(await panelApproval(c, "marketing.publish", d.material_id, d))) return fail(c, "step_up_required");
  const res = await queueMarketingPublication(c.env.SHOP_DB, c.get("principal"), {
    materialId: d.material_id,
    destinationIds: d.destination_ids,
    ...(d.scheduled_for !== undefined ? { scheduledFor: d.scheduled_for } : {}),
    ...(d.operation_key !== undefined ? { operationKey: d.operation_key } : {}),
  });
  if (res.outcome === "queued") {
    return c.json(
      {
        job_id: res.jobId,
        outbox_event_id: res.outboxEventId,
        publications: res.publications,
      },
      201,
    );
  }
  if (res.outcome === "blocked") {
    return c.json(
      {
        error: { code: res.blockerCode, message: "Publication blocked by pre-dispatch gate." },
        publications: res.publications,
      },
      409,
    );
  }
  if (res.outcome === "forbidden") return fail(c, "forbidden");
  if (res.outcome === "not_found") return fail(c, "not_found");
  return fail(c, "invalid_request");
});

ownerMarketing.get("/materials/:id/publications", async (c) => {
  const p = c.get("principal");
  if (p.kind !== "owner" && !p.scopes.includes("marketing.publish")) return fail(c, "forbidden");
  const publications = await listPublicationsForMaterial(c.env.SHOP_DB, c.req.param("id"));
  return c.json({ publications }, 200);
});

ownerMarketing.post("/publications/:id/continue", async (c) => {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return fail(c, "invalid_request");
  }
  const parsed = continuePublicationSchema.safeParse(raw);
  if (!parsed.success) return fail(c, "invalid_request");
  const d = parsed.data;
  if (d.action === "resume_held" && !(await panelApproval(c, "marketing.publish", c.req.param("id"), d))) return fail(c, "step_up_required");
  const res = await continuePublicationByOwner(c.env.SHOP_DB, c.get("principal"), {
    publicationId: c.req.param("id"),
    action: d.action,
    ...(d.zernio_receipt_ref !== undefined ? { zernioReceiptRef: d.zernio_receipt_ref } : {}),
    ...(d.external_post_id !== undefined ? { externalPostId: d.external_post_id } : {}),
    ...(d.external_post_url !== undefined ? { externalPostUrl: d.external_post_url } : {}),
  });
  if (res.outcome === "updated" || res.outcome === "already_published") {
    return c.json({ outcome: res.outcome, publication: res.publication }, 200);
  }
  if (res.outcome === "blocked") {
    return c.json(
      {
        error: { code: res.blockerCode, message: "Publication cannot resume while blocked." },
        publication: res.publication,
      },
      409,
    );
  }
  if (res.outcome === "forbidden") return fail(c, "forbidden");
  if (res.outcome === "not_found") return fail(c, "not_found");
  return fail(c, "invalid_request");
});
