// Step 16.1: Managed first-party public links, QR attribution, auditable
// destination revisions, and authorized print export (S10.01a, S12.03a).
import type { Principal } from "../auth/policy";
import { loadEvidence } from "../evidence/store";
import { quarantinedSql } from "../recovery/gates";
import {
  normalizeAttribution,
  SAFE_PAUSED_DESTINATION,
  validateFirstPartyDestination,
  validateSlug,
} from "./allowlist";
import {
  bytesToBase64,
  encodeQrMatrix,
  renderQrPng,
  renderQrSvg,
  renderTwoSidedPrintCards,
  type PrintExportVerification,
} from "./qr-encoder";

export type PublicLinkTargetKind = "product" | "batch" | "catalog" | "hsk_level" | "order_entry";
export type PublicLinkState = "ACTIVE" | "PAUSED";
export type PublicLinkEventKind = "qr_scan" | "short_visit" | "paused_visit";

export interface PublicLinkRow {
  readonly id: string;
  readonly slug: string;
  readonly target_kind: PublicLinkTargetKind;
  readonly product_id: string | null;
  readonly stock_lot_id: string | null;
  readonly print_group_ref: string | null;
  readonly source: string | null;
  readonly medium: string | null;
  readonly campaign_ref: string | null;
  readonly destination: string;
  readonly packaging_rights_verified: number;
  readonly rights_evidence_ref: string | null;
  readonly state: PublicLinkState;
  readonly revision: number;
  readonly created_by: string;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface PublicLinkView {
  readonly id: string;
  readonly slug: string;
  readonly targetKind: PublicLinkTargetKind;
  readonly productId: string | null;
  readonly stockLotId: string | null;
  readonly printGroupRef: string | null;
  readonly source: string | null;
  readonly medium: string | null;
  readonly campaignRef: string | null;
  readonly destination: string;
  readonly packagingRightsVerified: boolean;
  readonly rightsEvidenceRef: string | null;
  readonly state: PublicLinkState;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PublicLinkRevisionRow {
  readonly id: string;
  readonly link_id: string;
  readonly revision: number;
  readonly previous_destination: string | null;
  readonly next_destination: string;
  readonly previous_state: string | null;
  readonly next_state: PublicLinkState;
  readonly changed_by: string;
  readonly reason: string | null;
  readonly changed_at: string;
}

export interface LinkAttributionSummary {
  readonly qrScans: number;
  readonly shortVisits: number;
  readonly pausedVisits: number;
  readonly purchasesInferredFromScans: 0;
  readonly entitlementsGrantedFromScans: 0;
}

export interface CreatePublicLinkInput {
  readonly slug: string;
  readonly targetKind: PublicLinkTargetKind;
  readonly productId?: string | null;
  readonly stockLotId?: string | null;
  readonly printGroupRef?: string | null;
  readonly source?: string | null;
  readonly medium?: string | null;
  readonly campaignRef?: string | null;
  readonly destination: string;
  readonly packagingRightsVerified?: boolean;
  readonly rightsEvidenceRef?: string | null;
  readonly allowedOrigin?: string;
  readonly now?: Date;
}

export interface UpdatePublicLinkInput {
  readonly linkId: string;
  readonly expectedRevision: number;
  readonly destination?: string;
  readonly state?: PublicLinkState;
  readonly packagingRightsVerified?: boolean;
  readonly rightsEvidenceRef?: string | null;
  readonly source?: string | null;
  readonly medium?: string | null;
  readonly campaignRef?: string | null;
  readonly reason?: string | null;
  readonly allowedOrigin?: string;
  readonly now?: Date;
}

export type CreatePublicLinkResult =
  | { readonly outcome: "created"; readonly link: PublicLinkView }
  | { readonly outcome: "forbidden" | "invalid_request" | "duplicate_slug" | "product_not_found"; readonly error: string };

export type UpdatePublicLinkResult =
  | { readonly outcome: "updated"; readonly link: PublicLinkView }
  | { readonly outcome: "forbidden" | "not_found" | "conflict" | "invalid_request"; readonly error: string };

export type ResolvePublicLinkResult =
  | {
      readonly outcome: "active";
      readonly slug: string;
      readonly destination: string;
      readonly targetKind: PublicLinkTargetKind;
      readonly productId: string | null;
      readonly attribution: {
        readonly source: string | null;
        readonly medium: string | null;
        readonly campaignRef: string | null;
      };
      readonly deduped: boolean;
      readonly entitlementGranted: false;
    }
  | {
      readonly outcome: "paused";
      readonly slug: string;
      readonly safeDestination: string;
      readonly deduped: boolean;
      readonly entitlementGranted: false;
    }
  | {
      readonly outcome: "not_found";
      readonly safeDestination: string;
      readonly entitlementGranted: false;
    };

export interface PrintExportBundle {
  readonly link: PublicLinkView;
  readonly qrUrl: string;
  readonly svg: string;
  readonly pngBase64: string;
  readonly pngBytes: Uint8Array;
  readonly frontCardSvg: string;
  readonly backCardSvg: string;
  readonly verification: PrintExportVerification;
}

export type ExportPrintAssetsResult =
  | { readonly outcome: "ok"; readonly bundle: PrintExportBundle }
  | {
      readonly outcome: "forbidden" | "not_found" | "paused" | "packaging_rights_required";
      readonly error: string;
    };

function newId(prefix: "lnk" | "lrv" | "lev"): string {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 22)}`;
}

function iso(d?: Date): string {
  return (d ?? new Date()).toISOString();
}

function toView(row: PublicLinkRow): PublicLinkView {
  return {
    id: row.id,
    slug: row.slug,
    targetKind: row.target_kind,
    productId: row.product_id,
    stockLotId: row.stock_lot_id,
    printGroupRef: row.print_group_ref,
    source: row.source,
    medium: row.medium,
    campaignRef: row.campaign_ref,
    destination: row.destination,
    packagingRightsVerified: row.packaging_rights_verified === 1,
    rightsEvidenceRef: row.rights_evidence_ref,
    state: row.state,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function hashBucket(raw: string): Promise<string> {
  const bytes = new TextEncoder().encode(raw);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function createPublicLink(
  db: D1Database,
  principal: Principal,
  input: CreatePublicLinkInput,
): Promise<CreatePublicLinkResult> {
  if (principal.kind !== "owner") {
    return { outcome: "forbidden", error: "only owner may create managed public links" };
  }

  const slugCheck = validateSlug(input.slug);
  if (!slugCheck.ok) return { outcome: "invalid_request", error: slugCheck.error };

  const destCheck = validateFirstPartyDestination(input.destination, input.allowedOrigin);
  if (!destCheck.ok || !destCheck.normalized) {
    return { outcome: "invalid_request", error: destCheck.error ?? "invalid destination" };
  }

  const attrCheck = normalizeAttribution({
    ...(input.source !== undefined ? { source: input.source } : {}),
    ...(input.medium !== undefined ? { medium: input.medium } : {}),
    ...(input.campaignRef !== undefined ? { campaignRef: input.campaignRef } : {}),
  });
  if (!attrCheck.ok) return { outcome: "invalid_request", error: attrCheck.error };

  if (input.productId) {
    const product = await db
      .prepare("SELECT id FROM products WHERE id = ?")
      .bind(input.productId)
      .first<{ id: string }>();
    if (!product) {
      return { outcome: "product_not_found", error: "referenced product does not exist" };
    }
  }

  const existing = await db
    .prepare("SELECT id FROM public_links WHERE slug = ?")
    .bind(slugCheck.value)
    .first<{ id: string }>();
  if (existing) {
    return { outcome: "duplicate_slug", error: "slug already exists" };
  }

  const id = newId("lnk");
  const revId = newId("lrv");
  const nowStr = iso(input.now);
  const actor = `${principal.kind}:${principal.ref}`;
  const rightsFlag = input.packagingRightsVerified ? 1 : 0;

  await db.batch([
    db
      .prepare(
        `INSERT INTO public_links (
          id, slug, target_kind, product_id, stock_lot_id, print_group_ref,
          source, medium, campaign_ref, destination,
          packaging_rights_verified, rights_evidence_ref,
          state, revision, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 1, ?, ?, ?)`,
      )
      .bind(
        id,
        slugCheck.value,
        input.targetKind,
        input.productId ?? null,
        input.stockLotId ?? null,
        input.printGroupRef ?? null,
        attrCheck.value.source,
        attrCheck.value.medium,
        attrCheck.value.campaignRef,
        destCheck.normalized,
        rightsFlag,
        input.rightsEvidenceRef ?? null,
        actor,
        nowStr,
        nowStr,
      ),
    db
      .prepare(
        `INSERT INTO public_link_revisions (
          id, link_id, revision, previous_destination, next_destination,
          previous_state, next_state, changed_by, reason, changed_at
        ) VALUES (?, ?, 1, NULL, ?, NULL, 'ACTIVE', ?, 'created', ?)`,
      )
      .bind(revId, id, destCheck.normalized, actor, nowStr),
  ]);

  const created = await db.prepare("SELECT * FROM public_links WHERE id = ?").bind(id).first<PublicLinkRow>();
  if (!created) return { outcome: "invalid_request", error: "failed to read created link" };
  return { outcome: "created", link: toView(created) };
}

export async function updatePublicLink(
  db: D1Database,
  principal: Principal,
  input: UpdatePublicLinkInput,
): Promise<UpdatePublicLinkResult> {
  if (principal.kind !== "owner") {
    return { outcome: "forbidden", error: "only owner may update managed public links" };
  }

  const current = await db
    .prepare("SELECT * FROM public_links WHERE id = ?")
    .bind(input.linkId)
    .first<PublicLinkRow>();
  if (!current) return { outcome: "not_found", error: "link not found" };
  if (current.revision !== input.expectedRevision) {
    return { outcome: "conflict", error: "link revision conflict" };
  }

  let nextDestination = current.destination;
  if (input.destination !== undefined) {
    const destCheck = validateFirstPartyDestination(input.destination, input.allowedOrigin);
    if (!destCheck.ok || !destCheck.normalized) {
      return { outcome: "invalid_request", error: destCheck.error ?? "invalid destination" };
    }
    nextDestination = destCheck.normalized;
  }

  const nextState: PublicLinkState = input.state ?? current.state;
  const nextRights =
    input.packagingRightsVerified !== undefined
      ? input.packagingRightsVerified
        ? 1
        : 0
      : current.packaging_rights_verified;
  const nextEvidence =
    input.rightsEvidenceRef !== undefined ? input.rightsEvidenceRef : current.rights_evidence_ref;

  const attrCheck = normalizeAttribution({
    source: input.source !== undefined ? input.source : current.source,
    medium: input.medium !== undefined ? input.medium : current.medium,
    campaignRef: input.campaignRef !== undefined ? input.campaignRef : current.campaign_ref,
  });
  if (!attrCheck.ok) return { outcome: "invalid_request", error: attrCheck.error };

  const nextRev = current.revision + 1;
  const nowStr = iso(input.now);
  const actor = `${principal.kind}:${principal.ref}`;
  const revId = newId("lrv");

  const updateStmt = db
    .prepare(
      `UPDATE public_links
       SET destination = ?, state = ?, packaging_rights_verified = ?, rights_evidence_ref = ?,
           source = ?, medium = ?, campaign_ref = ?, revision = ?, updated_at = ?
       WHERE id = ? AND revision = ?`,
    )
    .bind(
      nextDestination,
      nextState,
      nextRights,
      nextEvidence,
      attrCheck.value.source,
      attrCheck.value.medium,
      attrCheck.value.campaignRef,
      nextRev,
      nowStr,
      current.id,
      current.revision,
    );

  const auditStmt = db
    .prepare(
      `INSERT INTO public_link_revisions (
        id, link_id, revision, previous_destination, next_destination,
        previous_state, next_state, changed_by, reason, changed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      revId,
      current.id,
      nextRev,
      current.destination,
      nextDestination,
      current.state,
      nextState,
      actor,
      input.reason ?? null,
      nowStr,
    );

  await db.batch([updateStmt, auditStmt]);

  const updated = await db
    .prepare("SELECT * FROM public_links WHERE id = ?")
    .bind(current.id)
    .first<PublicLinkRow>();
  if (!updated) return { outcome: "not_found", error: "link missing after update" };
  return { outcome: "updated", link: toView(updated) };
}

export async function resolvePublicLink(
  db: D1Database,
  rawSlug: string,
  options?: {
    readonly eventKind?: "qr_scan" | "short_visit";
    readonly dedupeInput?: string;
    readonly now?: Date;
  },
): Promise<ResolvePublicLinkResult> {
  const slugCheck = validateSlug(rawSlug);
  if (!slugCheck.ok) {
    return { outcome: "not_found", safeDestination: SAFE_PAUSED_DESTINATION, entitlementGranted: false };
  }

  const row = await db
    .prepare("SELECT * FROM public_links WHERE slug = ?")
    .bind(slugCheck.value)
    .first<PublicLinkRow>();
  if (!row) {
    return { outcome: "not_found", safeDestination: SAFE_PAUSED_DESTINATION, entitlementGranted: false };
  }

  const nowStr = iso(options?.now);
  const minuteWindow = nowStr.slice(0, 16); // YYYY-MM-DDTHH:MM privacy-safe time bucket
  const rawBucket = options?.dedupeInput
    ? `${row.id}:${options.dedupeInput}`
    : `${row.id}:${minuteWindow}`;
  const dedupeBucket = await hashBucket(rawBucket);

  if (row.state === "PAUSED") {
    const res = await db
      .prepare(
        `INSERT OR IGNORE INTO public_link_events (
          id, link_id, event_kind, dedupe_bucket, source, medium, campaign_ref, resolved_destination, observed_at
        ) VALUES (?, ?, 'paused_visit', ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        newId("lev"),
        row.id,
        dedupeBucket,
        row.source,
        row.medium,
        row.campaign_ref,
        SAFE_PAUSED_DESTINATION,
        nowStr,
      )
      .run();
    return {
      outcome: "paused",
      slug: row.slug,
      safeDestination: SAFE_PAUSED_DESTINATION,
      deduped: (res.meta.changes ?? 0) === 0,
      entitlementGranted: false,
    };
  }

  // Product-edit survival: if linked to a canonical product_id and destination is a /p/... route,
  // re-verify the product's current slug so product title/slug edits never break printed QRs.
  let resolvedDestination = row.destination;
  if (row.product_id !== null && row.destination.startsWith("/p/")) {
    const prod = await db
      .prepare("SELECT slug FROM products WHERE id = ?")
      .bind(row.product_id)
      .first<{ slug: string }>();
    if (prod?.slug) {
      const qIdx = row.destination.indexOf("?");
      const search = qIdx === -1 ? "" : row.destination.slice(qIdx);
      const candidate = `/p/${prod.slug}${search}`;
      const recheck = validateFirstPartyDestination(candidate);
      if (recheck.ok && recheck.normalized) {
        resolvedDestination = recheck.normalized;
      }
    }
  }

  const eventKind: PublicLinkEventKind = options?.eventKind ?? "qr_scan";
  const ins = await db
    .prepare(
      `INSERT OR IGNORE INTO public_link_events (
        id, link_id, event_kind, dedupe_bucket, source, medium, campaign_ref, resolved_destination, observed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      newId("lev"),
      row.id,
      eventKind,
      dedupeBucket,
      row.source,
      row.medium,
      row.campaign_ref,
      resolvedDestination,
      nowStr,
    )
    .run();

  return {
    outcome: "active",
    slug: row.slug,
    destination: resolvedDestination,
    targetKind: row.target_kind,
    productId: row.product_id,
    attribution: {
      source: row.source,
      medium: row.medium,
      campaignRef: row.campaign_ref,
    },
    deduped: (ins.meta.changes ?? 0) === 0,
    entitlementGranted: false,
  };
}

export async function exportLinkPrintAssets(
  db: D1Database,
  principal: Principal,
  linkId: string,
  options: { readonly shopOrigin: string; readonly modulePx?: number; readonly exactProductId?: string },
): Promise<ExportPrintAssetsResult> {
  if (principal.kind !== "owner") {
    return { outcome: "forbidden", error: "only owner may export QR print assets" };
  }

  const row = await db
    .prepare("SELECT * FROM public_links WHERE id = ?")
    .bind(linkId)
    .first<PublicLinkRow>();
  if (!row || (options.exactProductId !== undefined && (
    row.product_id !== options.exactProductId || !isProductPrintKind(row.target_kind)
  ))) return { outcome: "not_found", error: "link not found" };
  if (row.state !== "ACTIVE") {
    return { outcome: "paused", error: "paused links cannot be exported for printing" };
  }
  if (row.packaging_rights_verified !== 1) {
    return {
      outcome: "packaging_rights_required",
      error: "packaging permission must be verified before exporting print assets (S10.01a)",
    };
  }

  if (options.exactProductId !== undefined && (
    principal.via === "bridge" || !(await hasPackagingDocument(db, principal, row))
  )) {
    return { outcome: "packaging_rights_required", error: "recorded packaging rights evidence is required" };
  }

  let titleTj = "Маҳсулоти HSK AI Shop";
  let titleRu = "Товар HSK AI Shop";
  if (row.product_id) {
    const prod = await db
      .prepare("SELECT title_tj, title_ru FROM products WHERE id = ?")
      .bind(row.product_id)
      .first<{ title_tj: string; title_ru: string }>();
    if (prod) {
      titleTj = prod.title_tj;
      titleRu = prod.title_ru;
    }
  }

  const cleanOrigin = options.shopOrigin.replace(/\/+$/, "");
  const qrUrl = `${cleanOrigin}/q/${row.slug}`;
  const matrix = encodeQrMatrix(qrUrl);
  const svg = renderQrSvg(matrix, { modulePx: options.modulePx ?? 8 });
  const pngBytes = renderQrPng(matrix, { modulePx: options.modulePx ?? 8 });
  const pngBase64 = bytesToBase64(pngBytes);
  const { frontCardSvg, backCardSvg, verification } = renderTwoSidedPrintCards(matrix, {
    qrUrl,
    slug: row.slug,
    titleTj,
    titleRu,
    printGroupRef: row.print_group_ref,
    stockLotId: row.stock_lot_id,
  });

  return {
    outcome: "ok",
    bundle: {
      link: toView(row),
      qrUrl,
      svg,
      pngBase64,
      pngBytes,
      frontCardSvg,
      backCardSvg,
      verification,
    },
  };
}

function isProductPrintKind(kind: PublicLinkTargetKind): boolean {
  return kind === "product" || kind === "batch";
}

// The explicit, owner-verified registry link supplies the document association.
// A generic text reference, listing image or receipt is not a packaging document.
async function hasPackagingDocument(db: D1Database, principal: Principal, row: PublicLinkRow): Promise<boolean> {
  if (!row.rights_evidence_ref) return false;
  const evidence = await loadEvidence(db, row.rights_evidence_ref);
  return evidence?.kind === "supplier_document" && evidence.owner_kind === "owner" && evidence.owner_ref === principal.ref;
}

export async function listPublicLinks(
  db: D1Database,
  principal: Principal,
  productId?: string,
): Promise<{ readonly ok: true; readonly links: (PublicLinkView & { readonly productPrintAvailable?: boolean })[] } | { readonly ok: false; readonly error: string }> {
  if (principal.kind !== "owner") {
    return { ok: false, error: "only owner may list managed public links" };
  }
  if (productId !== undefined) {
    const rows = await db.prepare(
      `SELECT l.*, EXISTS (
        SELECT 1 FROM evidence_objects e WHERE e.id = l.rights_evidence_ref
          AND e.kind = 'supplier_document' AND e.owner_kind = 'owner' AND e.owner_ref = ?
          AND NOT ${quarantinedSql("evidence", "e.id")}
      ) AS has_packaging_document FROM public_links l
      WHERE l.product_id = ? AND l.target_kind IN ('product', 'batch')
      ORDER BY l.updated_at DESC, l.id DESC LIMIT 200`,
    ).bind(principal.ref, productId).all<PublicLinkRow & { has_packaging_document: number }>();
    return { ok: true, links: rows.results.map((row) => ({
      ...toView(row),
      productPrintAvailable: principal.via !== "bridge" && row.state === "ACTIVE" &&
        row.packaging_rights_verified === 1 && row.has_packaging_document === 1,
    })) };
  }
  const rows = await db
    .prepare("SELECT * FROM public_links ORDER BY updated_at DESC, id DESC LIMIT 200")
    .all<PublicLinkRow>();
  return { ok: true, links: rows.results.map(toView) };
}

export async function getLinkRevisions(
  db: D1Database,
  principal: Principal,
  linkId: string,
): Promise<readonly PublicLinkRevisionRow[]> {
  if (principal.kind !== "owner") return [];
  const rows = await db
    .prepare("SELECT * FROM public_link_revisions WHERE link_id = ? ORDER BY revision ASC")
    .bind(linkId)
    .all<PublicLinkRevisionRow>();
  return rows.results;
}

export async function getLinkAttributionSummary(
  db: D1Database,
  principal: Principal,
  linkId: string,
): Promise<LinkAttributionSummary | null> {
  if (principal.kind !== "owner") return null;
  const rows = await db
    .prepare(
      `SELECT event_kind, COUNT(*) AS cnt
       FROM public_link_events
       WHERE link_id = ?
       GROUP BY event_kind`,
    )
    .bind(linkId)
    .all<{ event_kind: PublicLinkEventKind; cnt: number }>();

  let qrScans = 0;
  let shortVisits = 0;
  let pausedVisits = 0;
  for (const r of rows.results) {
    if (r.event_kind === "qr_scan") qrScans = Number(r.cnt);
    else if (r.event_kind === "short_visit") shortVisits = Number(r.cnt);
    else if (r.event_kind === "paused_visit") pausedVisits = Number(r.cnt);
  }
  return {
    qrScans,
    shortVisits,
    pausedVisits,
    purchasesInferredFromScans: 0,
    entitlementsGrantedFromScans: 0,
  };
}
