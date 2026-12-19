// Step 16.2: Owner HTTP routes for A07.3 marketing materials & authorized destinations.
import { Hono } from "hono";
import { z } from "zod";
import { fail, type AppEnv } from "../http";
import {
  createMarketingMaterial,
  listMarketingMaterials,
  listSocialDestinations,
  registerSocialDestination,
  updateMarketingMaterial,
} from "./materials";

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

ownerMarketing.get("/destinations", async (c) => {
  const list = await listSocialDestinations(c.env.SHOP_DB, c.get("principal"));
  if (list === null) return fail(c, "forbidden");
  return c.json({ destinations: list }, 200);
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
