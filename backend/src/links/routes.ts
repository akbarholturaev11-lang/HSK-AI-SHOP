// Step 16.1: Public short-link redirect/resolve routes and owner QR management routes.
import { Hono } from "hono";
import { z } from "zod";
import { fail, type AppEnv } from "../http";
import {
  createPublicLink,
  exportLinkPrintAssets,
  getLinkAttributionSummary,
  getLinkRevisions,
  listPublicLinks,
  resolvePublicLink,
  updatePublicLink,
} from "./service";

const productRefSchema = z.string().regex(/^prd_[A-Za-z0-9_-]{22}$/);

const createBodySchema = z
  .object({
    slug: z.string().min(3).max(48),
    target_kind: z.enum(["product", "batch", "catalog", "hsk_level", "order_entry"]),
    product_id: z.string().min(5).max(64).nullable().optional(),
    stock_lot_id: z.string().min(1).max(64).nullable().optional(),
    print_group_ref: z.string().min(1).max(64).nullable().optional(),
    source: z.string().min(1).max(48).nullable().optional(),
    medium: z.string().min(1).max(48).nullable().optional(),
    campaign_ref: z.string().min(1).max(64).nullable().optional(),
    destination: z.string().min(1).max(256),
    packaging_rights_verified: z.boolean().optional(),
    rights_evidence_ref: z.string().min(1).max(128).nullable().optional(),
  })
  .strict();

const updateBodySchema = z
  .object({
    expected_revision: z.number().int().min(1),
    destination: z.string().min(1).max(256).optional(),
    state: z.enum(["ACTIVE", "PAUSED"]).optional(),
    packaging_rights_verified: z.boolean().optional(),
    rights_evidence_ref: z.string().min(1).max(128).nullable().optional(),
    source: z.string().min(1).max(48).nullable().optional(),
    medium: z.string().min(1).max(48).nullable().optional(),
    campaign_ref: z.string().min(1).max(64).nullable().optional(),
    reason: z.string().max(240).nullable().optional(),
  })
  .strict();

// Public routes mounted at root (/q/:slug and /api/v1/public/links/:slug).
// Never sets auth cookies, never grants entitlement, never leaks secrets.
export const publicLinks = new Hono<AppEnv>();

publicLinks.get("/q/:slug", async (c) => {
  const slug = c.req.param("slug");
  const mode = c.req.query("via") === "link" ? "short_visit" : "qr_scan";
  const dedupeHint = c.req.header("X-Scan-Bucket") ?? undefined;
  const resolved = await resolvePublicLink(c.env.SHOP_DB, slug, {
    eventKind: mode,
    ...(dedupeHint ? { dedupeInput: dedupeHint } : {}),
  });

  const target = resolved.outcome === "active" ? resolved.destination : resolved.safeDestination;
  const headers = new Headers({
    Location: target,
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Link-Status": resolved.outcome,
  });
  return new Response(null, { status: 302, headers });
});

publicLinks.get("/api/v1/public/links/:slug", async (c) => {
  const slug = c.req.param("slug");
  const mode = c.req.query("via") === "link" ? "short_visit" : "qr_scan";
  const dedupeHint = c.req.header("X-Scan-Bucket") ?? undefined;
  const resolved = await resolvePublicLink(c.env.SHOP_DB, slug, {
    eventKind: mode,
    ...(dedupeHint ? { dedupeInput: dedupeHint } : {}),
  });

  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  if (resolved.outcome === "not_found") {
    return c.json(resolved, 404);
  }
  return c.json(resolved, 200);
});

// Owner routes mounted at /api/v1/owner/links (behind requireKind("owner")).
export const ownerLinks = new Hono<AppEnv>();

ownerLinks.get("/", async (c) => {
  const principal = c.get("principal");
  const values = c.req.queries("product") ?? [];
  const product = productRefSchema.optional().safeParse(values[0]);
  if (!product.success || values.length > 1) return fail(c, "invalid_request");
  c.header("Cache-Control", "no-store");
  const res = await listPublicLinks(c.env.SHOP_DB, principal, product.data);
  if (!res.ok) return fail(c, "forbidden");
  return c.json({ links: res.links }, 200);
});

ownerLinks.post("/", async (c) => {
  const principal = c.get("principal");
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return fail(c, "invalid_request");
  }
  const parsed = createBodySchema.safeParse(raw);
  if (!parsed.success) return fail(c, "invalid_request");

  const d = parsed.data;
  const res = await createPublicLink(c.env.SHOP_DB, principal, {
    slug: d.slug,
    targetKind: d.target_kind,
    ...(d.product_id !== undefined ? { productId: d.product_id } : {}),
    ...(d.stock_lot_id !== undefined ? { stockLotId: d.stock_lot_id } : {}),
    ...(d.print_group_ref !== undefined ? { printGroupRef: d.print_group_ref } : {}),
    ...(d.source !== undefined ? { source: d.source } : {}),
    ...(d.medium !== undefined ? { medium: d.medium } : {}),
    ...(d.campaign_ref !== undefined ? { campaignRef: d.campaign_ref } : {}),
    destination: d.destination,
    ...(d.packaging_rights_verified !== undefined
      ? { packagingRightsVerified: d.packaging_rights_verified }
      : {}),
    ...(d.rights_evidence_ref !== undefined ? { rightsEvidenceRef: d.rights_evidence_ref } : {}),
    allowedOrigin: c.env.SHOP_ORIGIN,
  });

  if (res.outcome === "created") return c.json({ link: res.link }, 201);
  if (res.outcome === "forbidden") return fail(c, "forbidden");
  if (res.outcome === "duplicate_slug") return fail(c, "state_conflict");
  if (res.outcome === "product_not_found") return fail(c, "not_found");
  return fail(c, "invalid_request");
});

ownerLinks.patch("/:id", async (c) => {
  const principal = c.get("principal");
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return fail(c, "invalid_request");
  }
  const parsed = updateBodySchema.safeParse(raw);
  if (!parsed.success) return fail(c, "invalid_request");

  const d = parsed.data;
  const res = await updatePublicLink(c.env.SHOP_DB, principal, {
    linkId: c.req.param("id"),
    expectedRevision: d.expected_revision,
    ...(d.destination !== undefined ? { destination: d.destination } : {}),
    ...(d.state !== undefined ? { state: d.state } : {}),
    ...(d.packaging_rights_verified !== undefined
      ? { packagingRightsVerified: d.packaging_rights_verified }
      : {}),
    ...(d.rights_evidence_ref !== undefined ? { rightsEvidenceRef: d.rights_evidence_ref } : {}),
    ...(d.source !== undefined ? { source: d.source } : {}),
    ...(d.medium !== undefined ? { medium: d.medium } : {}),
    ...(d.campaign_ref !== undefined ? { campaignRef: d.campaign_ref } : {}),
    ...(d.reason !== undefined ? { reason: d.reason } : {}),
    allowedOrigin: c.env.SHOP_ORIGIN,
  });

  if (res.outcome === "updated") return c.json({ link: res.link }, 200);
  if (res.outcome === "forbidden") return fail(c, "forbidden");
  if (res.outcome === "not_found") return fail(c, "not_found");
  if (res.outcome === "conflict") return fail(c, "revision_conflict");
  return fail(c, "invalid_request");
});

ownerLinks.get("/:id/summary", async (c) => {
  const principal = c.get("principal");
  const linkId = c.req.param("id");
  const [summary, revisions] = await Promise.all([
    getLinkAttributionSummary(c.env.SHOP_DB, principal, linkId),
    getLinkRevisions(c.env.SHOP_DB, principal, linkId),
  ]);
  if (!summary) return fail(c, "forbidden");
  return c.json({ summary, revisions }, 200);
});

ownerLinks.get("/:id/product-print", async (c) => {
  const principal = c.get("principal");
  if (principal.via === "bridge") return fail(c, "forbidden");
  const product = productRefSchema.safeParse(c.req.query("product"));
  const side = z.enum(["front", "back"]).safeParse(c.req.query("side"));
  if (!product.success || !side.success || c.req.queries("product")?.length !== 1 || c.req.queries("side")?.length !== 1) {
    return fail(c, "invalid_request");
  }
  c.header("Cache-Control", "no-store");
  const res = await exportLinkPrintAssets(c.env.SHOP_DB, principal, c.req.param("id"), {
    shopOrigin: c.env.SHOP_ORIGIN, exactProductId: product.data,
  });
  if (res.outcome === "forbidden") return fail(c, "forbidden");
  if (res.outcome === "not_found") return fail(c, "not_found");
  if (res.outcome !== "ok") return fail(c, "state_conflict");
  return c.body(side.data === "front" ? res.bundle.frontCardSvg : res.bundle.backCardSvg, 200, {
    "Content-Type": "image/svg+xml; charset=utf-8",
    "Content-Disposition": `attachment; filename="qr-${res.bundle.link.slug}-${side.data}.svg"`,
    "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'",
    "X-Content-Type-Options": "nosniff",
  });
});

ownerLinks.get("/:id/export", async (c) => {
  const principal = c.get("principal");
  const linkId = c.req.param("id");
  const format = c.req.query("format") ?? "bundle";
  const res = await exportLinkPrintAssets(c.env.SHOP_DB, principal, linkId, {
    shopOrigin: c.env.SHOP_ORIGIN,
  });

  if (res.outcome === "forbidden") return fail(c, "forbidden");
  if (res.outcome === "not_found") return fail(c, "not_found");
  if (res.outcome !== "ok") {
    return fail(c, "state_conflict");
  }

  const { bundle } = res;
  if (format === "svg") {
    return new Response(bundle.svg, {
      status: 200,
      headers: {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }
  if (format === "png") {
    const body = new Uint8Array(bundle.pngBytes);
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store",
      },
    });
  }
  return c.json(
    {
      link: bundle.link,
      qr_url: bundle.qrUrl,
      svg: bundle.svg,
      png_base64: bundle.pngBase64,
      front_card_svg: bundle.frontCardSvg,
      back_card_svg: bundle.backCardSvg,
      verification: bundle.verification,
    },
    200,
  );
});
