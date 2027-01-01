// Step 5.3. Verified non-discounted source costing and 12/24h periodic checks
// (PLAN S06.04a, S01.04; migration 0015_source_costing.sql).
//
//   - Costing uses only a verified, active, unexpired, in-stock, normally
//     payable non-discounted price for the exact SKU and requested quantity
//     (respecting MOQ and currency). Temporary coupon prices are recorded for
//     visibility only and never lower the costing basis or bump
//     material_revision.
//   - Listing minimum prices, discounted-only prices, unverified references,
//     expired evidence, insufficient stock, below-MOQ quantities, or
//     unsupported providers leave the cost selection in `pending` with
//     explicit rejection reasons.
//   - Periodic 12h / 24h checks are scheduled through the existing job engine
//     (`catalog.source_check`) with per-window business keys so repeated runs
//     deduplicate, unsupported sources are never scheduled, and redundant
//     revalidation is skipped when a sibling source on the same SKU already
//     carries fresh verified cost evidence.
import type {
  SourceCostRejectReason,
  SourceCostSelection,
  SourcePriceBasis,
  VerifiedSourceCost,
} from "@hsk-ai-shop/shared";
import { isDirectLaklakProductUrl } from "../catalog/offers";
import { payloadHash } from "../auth/operator";
import { actorLabel, authorize, pauseScopesFor, type Principal } from "../auth/policy";
import { journalEntry } from "../db";
import { createJob } from "../jobs";
import { runUpdate } from "../operations";
import type { CatalogDenial } from "../catalog";

export const SUPPORTED_COST_PROVIDERS = new Set([
  "1688",
  "taobao",
  "tmall",
  "jd",
  "pinduoduo",
  "laklak",
]);

export function isSupportedCostProvider(provider: string): boolean {
  return SUPPORTED_COST_PROVIDERS.has(provider.trim().toLowerCase());
}

export const MONITOR_INTERVALS = [12, 24] as const;
export type MonitorIntervalHours = (typeof MONITOR_INTERVALS)[number];

const ID = {
  sku: /^sku_[A-Za-z0-9_-]{22}$/,
  source: /^src_[A-Za-z0-9_-]{22}$/,
};
const CURRENCY = /^[A-Z]{3}$/;

interface SourceCostRow {
  id: string;
  sku_id: string;
  provider: string;
  status: string;
  verification_state: string;
  source_price_minor: number | null;
  price_basis: string | null;
  temporary_coupon_price_minor: number | null;
  currency: string | null;
  moq: number | null;
  availability_state: string;
  source_qty: number | null;
  evidence_ref: string | null;
  observed_at: string | null;
  expires_at: string | null;
  monitor_interval_hours: number | null;
  material_revision: number;
  revision: number;
}

export interface SelectSourceCostInput {
  skuId: string;
  quantity: number;
  currency?: string;
  now?: Date;
}

export type SelectSourceCostResult =
  | { outcome: "ok"; selection: SourceCostSelection }
  | { outcome: "not_found" | "invalid_request" };

function evaluateSource(
  row: SourceCostRow,
  quantity: number,
  requiredCurrency: string | undefined,
  nowIso: string,
): { ok: true; cost: VerifiedSourceCost } | { ok: false; reasons: SourceCostRejectReason[] } {
  const reasons: SourceCostRejectReason[] = [];
  const provider = row.provider.trim().toLowerCase();
  const basis = (row.price_basis ?? "normal_payable") as SourcePriceBasis;

  if (row.status !== "ACTIVE") reasons.push("retired");
  if (row.verification_state !== "VERIFIED") reasons.push("unverified");
  if (!isSupportedCostProvider(provider)) reasons.push("unsupported_source");
  if (
    row.evidence_ref === null ||
    row.observed_at === null ||
    row.expires_at === null ||
    row.expires_at <= nowIso
  ) {
    reasons.push("expired_evidence");
  }

  if (row.availability_state === "unknown") {
    reasons.push("availability_unknown");
  } else if (row.availability_state === "out_of_stock") {
    reasons.push("out_of_stock");
  } else if (row.source_qty !== null && row.source_qty < quantity) {
    reasons.push("insufficient_qty");
  }

  if (row.source_price_minor === null || row.currency === null) {
    reasons.push("missing_price");
  } else if (requiredCurrency !== undefined && row.currency !== requiredCurrency) {
    reasons.push("currency_mismatch");
  }

  if (basis === "listing_minimum") reasons.push("listing_minimum_only");
  else if (basis === "discounted_only") reasons.push("discounted_only");
  else if (basis === "reference_unverified") reasons.push("unverified_price");

  if (row.moq !== null && quantity < row.moq) {
    reasons.push("below_moq");
  }

  if (reasons.length > 0) return { ok: false, reasons };

  const unitCost = row.source_price_minor as number;
  const totalCost = unitCost * quantity;
  if (!Number.isSafeInteger(totalCost)) {
    return { ok: false, reasons: ["missing_price"] };
  }

  return {
    ok: true,
    cost: {
      source_id: row.id,
      provider,
      unit_cost_minor: unitCost,
      total_cost_minor: totalCost,
      currency: row.currency as string,
      quantity,
      moq: row.moq,
      observed_at: row.observed_at as string,
      expires_at: row.expires_at as string,
      evidence_ref: row.evidence_ref as string,
      material_revision: row.material_revision,
      // Informational only; never used in unit_cost_minor or total_cost_minor.
      observed_coupon_price_minor: row.temporary_coupon_price_minor,
    },
  };
}

// Selects the lowest verified normally payable non-discounted source cost for
// an exact SKU and quantity. Never substitutes coupons, listing minimums, or
// unverified references; returns `pending` when no source qualifies.
export async function selectVerifiedSourceCost(
  db: D1Database,
  input: SelectSourceCostInput,
): Promise<SelectSourceCostResult> {
  if (
    !ID.sku.test(input.skuId) ||
    !Number.isSafeInteger(input.quantity) ||
    input.quantity < 1 ||
    (input.currency !== undefined && !CURRENCY.test(input.currency))
  ) {
    return { outcome: "invalid_request" };
  }
  const sku = await db.prepare("SELECT id FROM skus WHERE id = ?").bind(input.skuId).first<{ id: string }>();
  if (sku === null) return { outcome: "not_found" };

  const nowIso = (input.now ?? new Date()).toISOString();
  const rows = (
    await db
      .prepare(
        `SELECT id, sku_id, provider, status, verification_state, source_price_minor,
                price_basis, temporary_coupon_price_minor, currency, moq,
                availability_state, source_qty, evidence_ref, observed_at, expires_at,
                monitor_interval_hours, material_revision, revision
         FROM supplier_sources
         WHERE sku_id = ?
         ORDER BY created_at, id`,
      )
      .bind(input.skuId)
      .all<SourceCostRow>()
  ).results;

  const eligible: VerifiedSourceCost[] = [];
  const rejected: SourceCostSelection["rejected_sources"] = [];

  for (const row of rows) {
    const res = evaluateSource(row, input.quantity, input.currency, nowIso);
    if (res.ok) {
      eligible.push(res.cost);
    } else {
      rejected.push({
        source_id: row.id,
        provider: row.provider.trim().toLowerCase(),
        reasons: res.reasons,
      });
    }
  }

  if (eligible.length > 0) {
    eligible.sort((a, b) => {
      if (a.unit_cost_minor !== b.unit_cost_minor) return a.unit_cost_minor - b.unit_cost_minor;
      if (a.observed_at !== b.observed_at) return a.observed_at < b.observed_at ? 1 : -1;
      return a.source_id.localeCompare(b.source_id);
    });
    return {
      outcome: "ok",
      selection: {
        status: "verified",
        sku_id: input.skuId,
        quantity: input.quantity,
        selected: eligible[0] as VerifiedSourceCost,
        reasons: [],
        rejected_sources: rejected,
      },
    };
  }

  const reasonSet = new Set<SourceCostRejectReason>();
  for (const r of rejected) {
    for (const reason of r.reasons) reasonSet.add(reason);
  }
  if (reasonSet.size === 0) reasonSet.add("unverified");

  return {
    outcome: "ok",
    selection: {
      status: "pending",
      sku_id: input.skuId,
      quantity: input.quantity,
      selected: null,
      reasons: [...reasonSet],
      rejected_sources: rejected,
    },
  };
}

// ------------------------------------------------------------------ 12/24h monitoring

export type SourceMonitorDenial = CatalogDenial | "unsupported_source";

export interface ConfigureSourceMonitorInput {
  key: string;
  sourceId: string;
  expectedRevision: number;
  monitorIntervalHours: MonitorIntervalHours | null;
  now?: Date;
}

export type ConfigureSourceMonitorResult =
  | {
      outcome: "applied" | "replayed";
      sourceId: string;
      monitorIntervalHours: MonitorIntervalHours | null;
      revision: number;
    }
  | { outcome: SourceMonitorDenial };

// Owner-only. Enables 12h or 24h periodic monitoring on a verified, active,
// supported supplier source, or disables monitoring with null.
export async function configureSourceMonitoring(
  db: D1Database,
  principal: Principal,
  input: ConfigureSourceMonitorInput,
): Promise<ConfigureSourceMonitorResult> {
  const now = input.now ?? new Date();
  const decision = authorize(
    principal,
    {
      action: "source.configure_monitor",
      resource: { type: "source" },
      fields: ["monitor_interval_hours"],
      operationKey: input.key,
      expectedRevision: input.expectedRevision,
    },
    now,
  );
  if (!decision.allow) return { outcome: decision.code };
  if (
    !ID.source.test(input.sourceId) ||
    (input.monitorIntervalHours !== null &&
      !(MONITOR_INTERVALS as readonly number[]).includes(input.monitorIntervalHours))
  ) {
    return { outcome: "invalid_request" };
  }

  const source = await db
    .prepare(
      "SELECT id, provider, status, verification_state, revision FROM supplier_sources WHERE id = ?",
    )
    .bind(input.sourceId)
    .first<{
      id: string;
      provider: string;
      status: string;
      verification_state: string;
      revision: number;
    }>();
  if (source === null) return { outcome: "not_found" };

  const hash = await payloadHash("source.configure_monitor", source.id, {
    expected_revision: input.expectedRevision,
    monitor_interval_hours: input.monitorIntervalHours,
  });

  if ((await journalEntry(db, input.key)) === null) {
    if (source.revision !== input.expectedRevision) return { outcome: "conflict" };
    if (input.monitorIntervalHours !== null) {
      if (source.status !== "ACTIVE" || source.verification_state !== "VERIFIED") {
        return { outcome: "invalid_request" };
      }
      if (!isSupportedCostProvider(source.provider)) {
        return { outcome: "unsupported_source" };
      }
    }
  }

  const actor = actorLabel(principal);
  const r = await runUpdate(db, {
    table: "supplier_sources",
    id: source.id,
    expectedRevision: input.expectedRevision,
    operation: { key: input.key, actor, action: "source.configure_monitor", payloadHash: hash },
    credentialId: principal.credentialId,
    pauseScopes: pauseScopesFor(decision.rule, principal),
    set: {
      monitor_interval_hours: input.monitorIntervalHours,
      updated_at: now.toISOString(),
    },
    resourceType: "source",
    audit: { interval_hours: input.monitorIntervalHours ?? 0 },
    result: { source_id: source.id, monitor_interval_hours: input.monitorIntervalHours },
  });

  if (r.outcome === "applied" || r.outcome === "replayed") {
    return {
      outcome: r.outcome,
      sourceId: source.id,
      monitorIntervalHours: input.monitorIntervalHours,
      revision: r.revision,
    };
  }
  if (r.outcome === "revoked" || r.outcome === "paused" || r.outcome === "key_reused" || r.outcome === "conflict") {
    return { outcome: r.outcome };
  }
  return { outcome: "conflict" };
}

// ------------------------------------------------------------------ due check scheduling

export interface ScheduleSourceChecksInput {
  keyPrefix: string;
  skuId?: string;
  // Default true (S06.04a): skip revalidating a source when another active
  // supported source on the same SKU already has fresh verified cost evidence.
  onlyWhenNeeded?: boolean;
  inheritPriority?: number;
  systemNoCredential?: boolean;
  now?: Date;
}

export interface ScheduleSourceChecksResult {
  outcome: "ok" | "unauthorized" | "forbidden" | "invalid_request" | "paused" | "revoked";
  scheduled: { source_id: string; sku_id: string; job_id: string; interval_hours: MonitorIntervalHours }[];
  deduplicated: { source_id: string; sku_id: string; job_id: string }[];
  skipped_fresh: string[];
  skipped_covered: string[];
  skipped_unsupported: string[];
  laklak_checks: { offer_id: string; sku_id: string; job_id: string | null; outcome: "scheduled" | "deduplicated" | "requires_routine_scope" | "held_for_owner" }[];
}

function isFreshVerifiedCostRow(row: SourceCostRow, nowIso: string): boolean {
  return (
    row.status === "ACTIVE" &&
    row.verification_state === "VERIFIED" &&
    isSupportedCostProvider(row.provider) &&
    row.evidence_ref !== null &&
    row.observed_at !== null &&
    row.expires_at !== null &&
    row.expires_at > nowIso &&
    row.availability_state === "in_stock" &&
    row.source_price_minor !== null &&
    row.currency !== null &&
    (row.price_basis ?? "normal_payable") === "normal_payable"
  );
}

// Schedules supported 12h / 24h periodic verification checks through the
// existing job engine (`catalog.source_check`), deduplicating per window and
// revalidating only what is needed when `onlyWhenNeeded` is enabled.
export async function scheduleDueSourceChecks(
  db: D1Database,
  principal: Principal,
  input: ScheduleSourceChecksInput,
): Promise<ScheduleSourceChecksResult> {
  const empty: Omit<ScheduleSourceChecksResult, "outcome"> = {
    scheduled: [],
    deduplicated: [],
    skipped_fresh: [],
    skipped_covered: [],
    skipped_unsupported: [],
    laklak_checks: [],
  };

  const now = input.now ?? new Date();
  if (principal.kind === "customer") return { outcome: "forbidden", ...empty };
  if (principal.kind === "agent" && !principal.scopes.includes("catalog.prepare")) {
    return { outcome: "forbidden", ...empty };
  }
  if (!/^[A-Za-z0-9_-]{8,96}$/.test(input.keyPrefix)) {
    return { outcome: "invalid_request", ...empty };
  }
  if (input.skuId !== undefined && !ID.sku.test(input.skuId)) {
    return { outcome: "invalid_request", ...empty };
  }

  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const onlyWhenNeeded = input.onlyWhenNeeded ?? true;

  const monitored = (
    input.skuId === undefined
      ? await db
          .prepare(
            `SELECT id, sku_id, provider, status, verification_state, source_price_minor,
                    price_basis, temporary_coupon_price_minor, currency, moq,
                    availability_state, source_qty, evidence_ref, observed_at, expires_at,
                    monitor_interval_hours, material_revision, revision
             FROM supplier_sources
             WHERE status = 'ACTIVE' AND monitor_interval_hours IS NOT NULL
             ORDER BY sku_id, id`,
          )
          .all<SourceCostRow>()
      : await db
          .prepare(
            `SELECT id, sku_id, provider, status, verification_state, source_price_minor,
                    price_basis, temporary_coupon_price_minor, currency, moq,
                    availability_state, source_qty, evidence_ref, observed_at, expires_at,
                    monitor_interval_hours, material_revision, revision
             FROM supplier_sources
             WHERE status = 'ACTIVE' AND monitor_interval_hours IS NOT NULL AND sku_id = ?
             ORDER BY id`,
          )
          .bind(input.skuId)
          .all<SourceCostRow>()
  ).results;

  // Group fresh verified siblings by SKU so we only revalidate what is needed.
  const freshBySku = new Map<string, Set<string>>();
  if (onlyWhenNeeded && monitored.length > 0) {
    const skuIds = [...new Set(monitored.map((r) => r.sku_id))];
    const placeholders = skuIds.map(() => "?").join(", ");
    const siblings = (
      await db
        .prepare(
          `SELECT id, sku_id, provider, status, verification_state, source_price_minor,
                  price_basis, temporary_coupon_price_minor, currency, moq,
                  availability_state, source_qty, evidence_ref, observed_at, expires_at,
                  monitor_interval_hours, material_revision, revision
           FROM supplier_sources
           WHERE status = 'ACTIVE' AND sku_id IN (${placeholders})`,
        )
        .bind(...skuIds)
        .all<SourceCostRow>()
    ).results;
    for (const s of siblings) {
      if (isFreshVerifiedCostRow(s, nowIso)) {
        let set = freshBySku.get(s.sku_id);
        if (set === undefined) {
          set = new Set<string>();
          freshBySku.set(s.sku_id, set);
        }
        set.add(s.id);
      }
    }
  }

  for (const row of monitored) {
    const interval = row.monitor_interval_hours;
    if (interval !== 12 && interval !== 24) continue;

    if (!isSupportedCostProvider(row.provider)) {
      empty.skipped_unsupported.push(row.id);
      continue;
    }

    const intervalMs = interval * 60 * 60 * 1000;
    const observedMs = row.observed_at === null ? Number.NaN : Date.parse(row.observed_at);
    const expired = row.expires_at === null || row.expires_at <= nowIso;
    const intervalElapsed = !Number.isFinite(observedMs) || nowMs - observedMs >= intervalMs;

    if (!expired && !intervalElapsed) {
      empty.skipped_fresh.push(row.id);
      continue;
    }

    if (onlyWhenNeeded) {
      const freshSiblings = freshBySku.get(row.sku_id);
      if (freshSiblings !== undefined) {
        const hasOtherFresh = [...freshSiblings].some((id) => id !== row.id);
        if (hasOtherFresh) {
          empty.skipped_covered.push(row.id);
          continue;
        }
      }
    }

    const bucket = Math.floor(nowMs / intervalMs);
    const businessKey = `srcchk:${row.id}:${bucket}`;
    const opKey = `${input.keyPrefix}_${row.id.slice(4)}`.slice(0, 128);

    const created = await createJob(db, principal, {
      key: opKey,
      kind: "catalog.source_check",
      targetKind: "source",
      targetRef: row.id,
      businessKey,
      runner: "agent",
      agentScope: "catalog.prepare",
      priority: "price_check",
      ...(input.inheritPriority === undefined ? {} : { inheritPriority: input.inheritPriority }),
      ...(input.systemNoCredential === true ? { systemNoCredential: true } : {}),
      now,
    });

    if (created.outcome === "applied" || created.outcome === "replayed") {
      empty.scheduled.push({
        source_id: row.id,
        sku_id: row.sku_id,
        job_id: created.job.id,
        interval_hours: interval,
      });
    } else if (created.outcome === "duplicate" && created.jobId !== undefined) {
      empty.deduplicated.push({
        source_id: row.id,
        sku_id: row.sku_id,
        job_id: created.jobId,
      });
    } else if (created.outcome === "paused" || created.outcome === "revoked" || created.outcome === "forbidden") {
      return { outcome: created.outcome, ...empty };
    }
  }

  // A LakLak retail offer has its own observation and may have no supplier
  // record at all. Never treat a China cost check as confirming this price.
  const retail = await db.prepare(
    `SELECT o.id, o.sku_id, o.destination_ref, o.revision, o.status, p.status AS product_status
     FROM offers o JOIN skus s ON s.id=o.sku_id JOIN products p ON p.id=s.product_id
     WHERE o.channel='laklak' AND s.status='ACTIVE' AND (
       (o.status='PUBLISHED' AND p.status='PUBLISHED' AND (o.expires_at IS NULL OR o.expires_at <= ?))
       ${input.skuId ? "OR o.status='UNPUBLISHED' OR p.status='UNPUBLISHED'" : ""})
       ${input.skuId ? "AND o.sku_id=?" : ""}
     ORDER BY o.id`).bind(nowIso, ...(input.skuId ? [input.skuId] : [])).all<{
       id: string; sku_id: string; destination_ref: string | null; revision: number; status: string; product_status: string
     }>();
  for (const offer of retail.results) {
    // Explain the real, already-withdrawn SKU on explicit lookup, but do not
    // draw it into periodic work or let fresh public stock reopen the hold.
    if (offer.status === "UNPUBLISHED" || offer.product_status === "UNPUBLISHED") {
      empty.laklak_checks.push({ offer_id: offer.id, sku_id: offer.sku_id, job_id: null, outcome: "held_for_owner" });
      continue;
    }
    if (!isDirectLaklakProductUrl(offer.destination_ref)) continue;
    if (principal.kind === "agent" && !principal.scopes.includes("routine.work")) {
      empty.laklak_checks.push({ offer_id: offer.id, sku_id: offer.sku_id, job_id: null, outcome: "requires_routine_scope" });
      continue;
    }
    const created = await createJob(db, principal, {
      key: `${input.keyPrefix}_lk_${offer.id.slice(4)}`.slice(0, 128),
      kind: "catalog.laklak_check", targetKind: "offer", targetRef: offer.id,
      businessKey: `laklakchk:${offer.id}:${offer.revision}`, runner: "agent", agentScope: "routine.work",
      priority: "price_check", now,
      ...(input.inheritPriority === undefined ? {} : { inheritPriority: input.inheritPriority }),
      ...(input.systemNoCredential === true ? { systemNoCredential: true } : {}),
    });
    if (created.outcome === "applied" || created.outcome === "replayed" || created.outcome === "duplicate") {
      const jobId = "job" in created ? created.job.id : created.jobId;
      if (jobId) empty.laklak_checks.push({ offer_id: offer.id, sku_id: offer.sku_id, job_id: jobId,
        outcome: created.outcome === "applied" ? "scheduled" : "deduplicated" });
    } else if (created.outcome === "forbidden" || created.outcome === "paused" || created.outcome === "revoked") {
      return { outcome: created.outcome, ...empty };
    } else {
      return { outcome: "invalid_request", ...empty };
    }
  }
  return { outcome: "ok", ...empty };
}

const SCHEDULED_SOURCE_CHECK_PRINCIPAL: Principal = {
  kind: "service",
  ref: "shop-scheduled-source-checks",
  credentialId: "",
  expiresAt: "2999-12-31T23:59:59.000Z",
  scopes: ["catalog.prepare"],
};

/**
 * Scheduled Worker turn (PLAN S06.04a): queues overdue 12h/24h monitored
 * supplier sources as `catalog.source_check` agent jobs, respecting automation
 * pause and per-window deduplication.
 */
export function scheduleSystemDueSourceChecks(
  db: D1Database,
  now: Date = new Date(),
): Promise<ScheduleSourceChecksResult> {
  const hourBucket = Math.floor(now.getTime() / 3_600_000);
  return scheduleDueSourceChecks(db, SCHEDULED_SOURCE_CHECK_PRINCIPAL, {
    keyPrefix: `cron_srcchk_${String(hourBucket)}`,
    onlyWhenNeeded: true,
    systemNoCredential: true,
    now,
  });
}
