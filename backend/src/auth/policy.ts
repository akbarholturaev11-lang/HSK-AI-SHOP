// Step 3.1. One actor, resource, action and field policy (PLAN S15.01a,
// S15.02b, S01.06; design.md contracts for offer.verify_laklak and
// order.submit_custom_request).
//
// Rules:
// - Deny by default: an action that is not in POLICY is refused.
// - The principal comes from a server-side credential lookup, never from the
//   request. A body that names a role, actor or owner is refused.
// - A customer reaches only resources it owns. A cross-account request gets
//   not_found, so it cannot learn that the resource exists.
// - An agent acts only inside its task scope, and never on money: every
//   money action is owner-only, checked here and again when POLICY loads.
// - A write needs an operation key; an update also needs the expected
//   revision. Revocation is re-checked inside the write batch (db.ts).
// - Step 3.2: an owner pause blocks new commitments (new_orders) or agent
//   and service writes (automation). Actions marked obligation continue,
//   so paid orders, support, refunds and notices are never stranded.

import { ROUTINE_SCOPE, type PauseScope } from "@hsk-ai-shop/shared";

export const PRINCIPAL_KINDS = ["owner", "customer", "agent", "service"] as const;
export type PrincipalKind = (typeof PRINCIPAL_KINDS)[number];

export interface Principal {
  kind: PrincipalKind;
  ref: string;
  credentialId: string;
  expiresAt: string; // UTC ISO instant
  scopes: readonly string[]; // agent task scopes; empty for other kinds
  // Step 4.5. "bridge" for an owner credential issued from a verified parent
  // admin assertion; absent for every other credential.
  via?: "bridge";
  // OAuth access tokens are confined to the canonical MCP resource.
  mcpOAuth?: true;
  mcpOAuthResource?: string;
}

export type ResourceType = "offer" | "order" | "credential" | "payment" | "refund" | "pause" | "evidence" | "job" | "product" | "sku" | "source" | "media" | "inbox" | "support" | "account" | "marketing";

export interface Resource {
  type: ResourceType;
  // Owning customer, for customer-owned resources. null when the resource
  // exists but has no customer owner; undefined for a create.
  ownerRef?: string | null;
}

// "claim" takes the next eligible row: it needs an operation key but no
// expected revision, because the caller does not know which row it gets.
type WriteMode = false | "create" | "update" | "claim";

export interface Rule {
  resource: ResourceType;
  actors: readonly PrincipalKind[];
  // Optional body field allowlist. When omitted, route-level strict Zod
  // schemas validate fields while RESERVED_FIELDS remain refused everywhere.
  fields?: readonly string[];
  write: WriteMode;
  // A customer actor must own the resource (or be creating its own).
  ownership?: boolean;
  // Moves, confirms or refunds money: owner only (S01.06, S15.02b).
  money?: boolean;
  // Task scope an agent credential must carry for this action.
  agentScope?: string;
  // New commitment stopped by this owner pause scope.
  pauseScope?: PauseScope;
  // Serves an existing obligation; never stopped by a pause.
  obligation?: boolean;
  // Owner must confirm with a fresh passkey for this exact request (3.2).
  stepUp?: boolean;
}

// Field names that would let a caller claim an identity. Refused everywhere.
export const RESERVED_FIELDS: readonly string[] = [
  "role",
  "actor",
  "actor_kind",
  "actor_ref",
  "principal",
  "principal_kind",
  "principal_ref",
  "owner",
  "owner_ref",
  "customer_id",
  "credential_id",
  "scopes",
];

// Actions are added together with their route and tests. Field lists follow
// the proposed contracts in design.md; money actions accept no body field
// until their own step (8.x, 10.x) defines one.
export const POLICY = {
  "offer.verify_laklak": {
    resource: "offer",
    actors: ["owner"],
    fields: [
      "listing_url",
      "price_tjs_minor",
      "availability_state",
      "available_qty",
      "observed_at",
      "evidence_note",
    ],
    write: "update",
  },
  "offer.prepare_draft": {
    resource: "offer",
    actors: ["owner", "agent"],
    fields: ["title_tj", "title_ru", "description_tj", "description_ru", "source_url"],
    write: "update",
    agentScope: "catalog.prepare",
  },
  "order.submit_custom_request": {
    resource: "order",
    actors: ["customer"],
    fields: [
      "request_text",
      "request_quantity",
      "request_preferences",
      "request_source_url",
      "request_media_refs",
      "acquisition_link_slug",
      "acquisition_event_id",
    ],
    write: "create",
    ownership: true,
    pauseScope: "new_orders",
  },
  "inbox.read": {
    resource: "inbox",
    actors: ["customer"],
    fields: [],
    write: false,
    ownership: true,
  },
  // S04.01k. Support, address, settings and deletion belong to the account the
  // buyer already has, so an owner pause on new orders never stops them.
  "support.create": {
    resource: "support",
    actors: ["customer"],
    fields: ["message", "order_ref"],
    write: "create",
    ownership: true,
    obligation: true,
  },
  "support.answer": {
    resource: "support",
    actors: ["owner"],
    fields: ["status", "reply"],
    write: "update",
    obligation: true,
  },
  "account.save_address": {
    resource: "account",
    actors: ["customer"],
    fields: ["label", "recipient_name", "contact_phone", "locality_id", "street", "delivery_note"],
    write: "create",
    ownership: true,
    obligation: true,
  },
  "account.edit_address": {
    resource: "account",
    actors: ["customer"],
    fields: ["label", "recipient_name", "contact_phone", "locality_id", "street", "delivery_note"],
    write: "update",
    ownership: true,
    obligation: true,
  },
  "account.default_address": {
    resource: "account",
    actors: ["customer"],
    fields: [],
    write: "update",
    ownership: true,
    obligation: true,
  },
  "account.edit_settings": {
    resource: "account",
    actors: ["customer"],
    fields: ["locale", "promotional_notifications_enabled"],
    write: "update",
    ownership: true,
    obligation: true,
  },
  "account.request_deletion": {
    resource: "account",
    actors: ["customer"],
    fields: ["confirmed"],
    write: "create",
    ownership: true,
    obligation: true,
  },
  "order.read": {
    resource: "order",
    actors: ["owner", "customer"],
    fields: [],
    write: false,
    ownership: true,
  },
  "order.save_quote_draft": {
    resource: "order",
    actors: ["owner"],
    write: "update",
    pauseScope: "new_orders",
  },
  "order.decide_quote": {
    resource: "order",
    actors: ["owner"],
    write: "update",
  },
  "order.verify_quote_source": {
    resource: "order",
    actors: ["owner"],
    write: "update",
    pauseScope: "new_orders",
  },
  "order.issue_reviewed_quote": {
    resource: "order",
    actors: ["owner"],
    write: "update",
    pauseScope: "new_orders",
  },
  "order.accept_reviewed_quote": {
    resource: "order",
    actors: ["customer"],
    write: "update",
    ownership: true,
    pauseScope: "new_orders",
  },
  // Panel plan 4.1. After the payment: the owner records what was bought, an
  // agent moves the shipment. An owner pause never stops a paid order.
  "order.record_purchase": { resource: "order", actors: ["owner"], write: "update", money: true, obligation: true, stepUp: true },
  "order.hold_purchase": { resource: "order", actors: ["owner"], write: "update", obligation: true },
  "order.move_shipment": { resource: "order", actors: ["agent"], write: "claim", obligation: true, agentScope: ROUTINE_SCOPE },
  "order.read_work": { resource: "order", actors: ["agent"], write: false, agentScope: ROUTINE_SCOPE },
  "order.prepare_quote": { resource: "order", actors: ["agent"], write: "claim", pauseScope: "automation", agentScope: ROUTINE_SCOPE },
  // Panel plan 4.3. Routine organic posts to owner-named accounts.
  "marketing.read_work": { resource: "marketing", actors: ["agent"], write: false, agentScope: ROUTINE_SCOPE },
  "marketing.queue_post": { resource: "marketing", actors: ["agent"], write: "claim", pauseScope: "automation", agentScope: ROUTINE_SCOPE },
  // The reviewed contract terms a buyer accepts with a price from China.
  "checkout_terms.record": { resource: "order", actors: ["owner"], write: "update", stepUp: true },
  "checkout_terms.end": { resource: "order", actors: ["owner"], write: "update", obligation: true, stepUp: true },
  // The rate a China price is calculated with (S01.04). The price itself goes
  // out only with the owner's passkey.
  "fx.record": { resource: "payment", actors: ["owner"], write: "create" },
  "receiving.prepare_draft": {
    resource: "payment",
    actors: ["owner"],
    fields: ["bank_name", "recipient_name", "account_or_card"],
    write: "create",
    stepUp: true,
  },
  "receiving.activate_method": {
    resource: "payment", actors: ["owner"], write: "update", money: true, stepUp: true,
  },
  "receiving.deactivate_method": {
    resource: "payment", actors: ["owner"], write: "update", obligation: true,
  },
  // S08.05a: limits only. Saving them moves no money and opens no payment.
  "finance.settings_update": {
    resource: "payment",
    actors: ["owner"],
    fields: ["expected_version", "budget_tjs_minor", "protected_reserve_tjs_minor", "min_margin_bps", "target_margin_bps"],
    write: "update",
    money: true,
    stepUp: true,
  },
  "payment.reconcile_bank": {
    resource: "payment", actors: ["owner"], write: "update", money: true, obligation: true, stepUp: true,
  },
  "payment.confirm_receipt": {
    resource: "payment",
    actors: ["owner"],
    fields: [],
    write: "update",
    money: true,
    obligation: true,
    stepUp: true,
  },
  "refund.approve_reviewed_return": { resource:"refund",actors:["owner"],write:"update",money:true,obligation:true,stepUp:true },
  // Panel plan 3.4: an extra payment, or what was left after the purchase.
  "refund.record_payback": { resource:"refund",actors:["owner"],write:"create",money:true,obligation:true,stepUp:true },
  "refund.record_reviewed_transfer": { resource:"refund",actors:["owner"],write:"update",money:true,obligation:true,stepUp:true },
  "refund.approve": {
    resource: "refund",
    actors: ["owner"],
    fields: [],
    write: "update",
    money: true,
    obligation: true,
    stepUp: true,
  },
  // Pausing is immediate; resuming needs a step-up (checked by the route,
  // because it depends on the requested value).
  "shop.set_pause": {
    resource: "pause",
    actors: ["owner"],
    fields: ["active", "reason"],
    write: "update",
    obligation: true,
  },
  // Step 3.3. Private evidence. Each actor uploads only the kinds its role
  // needs (evidence/store.ts) and reads only its own; the owner reads all.
  // A receipt for an existing order is not a new commitment, so the
  // new_orders pause does not stop it; agent uploads stop under automation.
  "evidence.upload": {
    resource: "evidence",
    actors: ["owner", "customer", "agent"],
    fields: [],
    write: "create",
    ownership: true,
    agentScope: "catalog.prepare",
  },
  "evidence.read": {
    resource: "evidence",
    actors: ["owner", "customer", "agent"],
    fields: [],
    write: false,
    ownership: true,
    agentScope: "catalog.prepare",
  },
  // Step 3.7. Agent job API over REST and Remote MCP (jobs/index.ts holds the
  // lease, fencing and scope rules). An agent needs the jobs.run scope to use
  // the API at all, and the job's own scope to see or claim a given job.
  // Lease and revision fields (generation, expected_revision) are control
  // fields, checked by the job module, not listed here.
  "job.read": {
    resource: "job",
    actors: ["agent"],
    fields: [],
    write: false,
    agentScope: "jobs.run",
  },
  "job.list": {
    resource: "job",
    actors: ["agent"],
    fields: ["view"],
    write: false,
    agentScope: "jobs.run",
  },
  "job.claim": {
    resource: "job",
    actors: ["agent"],
    fields: ["job_id", "lease_seconds"],
    write: "claim",
    agentScope: "jobs.run",
  },
  "job.renew": {
    resource: "job",
    actors: ["agent"],
    fields: ["lease_seconds"],
    write: "update",
    agentScope: "jobs.run",
  },
  "job.checkpoint": {
    resource: "job",
    actors: ["agent"],
    fields: ["checkpoint", "next_action", "outputs", "effect"],
    write: "update",
    agentScope: "jobs.run",
  },
  "job.release": {
    resource: "job",
    actors: ["agent"],
    fields: [],
    write: "update",
    agentScope: "jobs.run",
  },
  "job.block": {
    resource: "job",
    actors: ["agent"],
    fields: ["code"],
    write: "update",
    agentScope: "jobs.run",
  },
  "job.unblock": {
    resource: "job",
    actors: ["agent"],
    fields: [],
    write: "update",
    agentScope: "jobs.run",
  },
  "job.retry": {
    resource: "job",
    actors: ["agent"],
    fields: ["code"],
    write: "update",
    agentScope: "jobs.run",
  },
  "job.fail": {
    resource: "job",
    actors: ["agent"],
    fields: ["code"],
    write: "update",
    agentScope: "jobs.run",
  },
  "job.complete": {
    resource: "job",
    actors: ["agent"],
    fields: ["result_ref"],
    write: "update",
    agentScope: "jobs.run",
  },
  // S06.07a: the owner continues, returns or stops any agent job by hand.
  "owner_job.control": {
    resource: "job",
    actors: ["owner"],
    fields: ["action", "effect"],
    write: "update",
  },
  // Step 4.1. Canonical catalog. Agents with catalog.prepare draft products,
  // resolve exact SKUs and open draft offers. The routine-work right adds
  // correcting texts, LakLak facts, the owner's photos and taking off sale.
  "product.create": {
    resource: "product",
    actors: ["owner", "agent"],
    fields: ["slug", "title_tj", "title_ru", "description_tj", "description_ru", "scope", "categories", "tags"],
    write: "create",
    agentScope: "catalog.prepare",
  },
  "product.set_categories": {
    resource: "product",
    actors: ["owner"],
    fields: ["categories"],
    write: "update",
  },
  "product.edit_text": {
    resource: "product",
    actors: ["owner", "agent"],
    fields: ["title_tj", "title_ru", "description_tj", "description_ru", "categories", "tags"],
    write: "update",
    agentScope: ROUTINE_SCOPE,
  },
  "product.publish": {
    resource: "product",
    actors: ["owner"],
    fields: [],
    write: "update",
  },
  "product.unpublish": {
    resource: "product",
    actors: ["owner"],
    fields: [],
    write: "update",
  },
  "sku.resolve": {
    resource: "sku",
    actors: ["owner", "agent"],
    fields: ["product_id", "attributes", "pack_qty", "barcode", "weight_g"],
    write: "create",
    agentScope: "catalog.prepare",
  },
  // Only what buyers read; the exact variant itself never changes (S06.01e).
  "sku.edit_names": {
    resource: "sku",
    actors: ["agent"],
    fields: ["names"],
    write: "update",
    agentScope: ROUTINE_SCOPE,
  },
  // Step 4.6. Catalog list, detail and offer editor (A02.1, A02.2).
  // Agents with catalog.prepare may read products/SKUs to prepare drafts.
  "product.read": {
    resource: "product",
    actors: ["owner", "agent"],
    fields: [],
    write: false,
    agentScope: "catalog.prepare",
  },
  "offer.edit": {
    resource: "offer",
    actors: ["owner"],
    fields: [
      "status",
      "price_tjs_minor",
      "availability_state",
      "available_qty",
      "observed_at",
      "expires_at",
      "eta_min_days",
      "eta_max_days",
      "destination_ref",
      "reason",
    ],
    write: "update",
  },
  // What the LakLak page shows now, with a screenshot. The owner uses the
  // offer editor for the same facts.
  "offer.observe_listing": { // a LakLak page, or a seller's page in China
    resource: "offer",
    actors: ["agent"],
    fields: ["listing_url", "price_tjs_minor", "availability_state", "available_qty", "evidence_id"],
    write: "update",
    agentScope: ROUTINE_SCOPE,
  },
  // Off the website at the owner's word (owner decision 2026-12-29). There is
  // no agent action the other way: only the owner puts it back.
  "offer.take_off_sale": {
    resource: "offer",
    actors: ["agent"],
    fields: ["reason"],
    write: "update",
    agentScope: ROUTINE_SCOPE,
  },
  "offer.create": {
    resource: "offer",
    actors: ["owner", "agent"],
    fields: ["sku_id", "channel"],
    write: "create",
    agentScope: "catalog.prepare",
  },
  // Step 5.1. A02.3 verified intake (S06.02a, S06.06). Agents with
  // catalog.prepare may submit and resume intake drafts alongside the owner.
  "intake.read": {
    resource: "job",
    actors: ["owner", "agent"],
    fields: [],
    write: false,
    agentScope: "catalog.prepare",
  },
  "intake.submit": {
    resource: "job",
    actors: ["owner", "agent"],
    fields: [
      "channel",
      "product_id",
      "query",
      "source_url",
      "provider",
      "listing_ref",
      "exact_variant_ref",
      "pack_qty",
      "attributes",
      "barcode",
      "price_minor",
      "currency",
      "price_basis",
      "cargo_cost_minor",
      "availability_state",
      "available_qty",
      "evidence_ids",
      "observed_at",
    ],
    write: "create",
    agentScope: "catalog.prepare",
  },
  "intake.resume": {
    resource: "job",
    actors: ["owner", "agent"],
    fields: [
      "channel",
      "product_id",
      "query",
      "source_url",
      "provider",
      "listing_ref",
      "exact_variant_ref",
      "pack_qty",
      "attributes",
      "barcode",
      "price_minor",
      "currency",
      "price_basis",
      "cargo_cost_minor",
      "availability_state",
      "available_qty",
      "evidence_ids",
      "observed_at",
    ],
    write: "update",
    agentScope: "catalog.prepare",
  },
  // Step 5.2. SKU media provenance, rights and approved square WebP (S06.05a).
  "media.read": {
    resource: "media",
    actors: ["owner", "agent"],
    fields: [],
    write: false,
    agentScope: "catalog.prepare",
  },
  "media.bind": {
    resource: "media",
    actors: ["owner", "agent"],
    fields: ["sku_id", "evidence_id", "source_id", "rights_state", "rights_note", "exact_color", "alt_tj", "alt_ru", "sort_order"],
    write: "create",
    agentScope: "catalog.prepare",
  },
  // An agent may only approve the owner's own photo (media/index.ts).
  "media.review": {
    resource: "media",
    actors: ["owner", "agent"],
    agentScope: ROUTINE_SCOPE,
    fields: ["rights_state", "rights_note", "accuracy_state", "accuracy_blocker", "exact_color", "alt_tj", "alt_ru", "sort_order",
      "square_evidence_id"],
    write: "update",
  },
  // PLAN S12.04g. Product video: only the owner uploads, approves or retires.
  "video.read": {
    resource: "media",
    actors: ["owner"],
    fields: [],
    write: false,
  },
  "video.upload": {
    resource: "media",
    actors: ["owner"],
    fields: ["product_id"],
    write: "create",
  },
  "video.review": {
    resource: "media",
    actors: ["owner"],
    fields: ["rights_state", "languages", "learning_tags"],
    write: "update",
  },
  "video.retire": {
    resource: "media",
    actors: ["owner"],
    fields: [],
    write: "update",
  },
  // Step 4.3. Kit composition, kept by the owner or a catalog agent.
  "bundle.set_composition": {
    resource: "sku",
    actors: ["owner", "agent"],
    fields: ["components"],
    write: "update",
    agentScope: "catalog.prepare",
  },
  // Step 4.2. Supplier sources on exact variants. Agents with catalog.prepare
  // attach, observe and retire sources; only the owner restores an older
  // revision.
  "source.read": {
    resource: "source",
    actors: ["owner", "agent"],
    fields: [],
    write: false,
    agentScope: "catalog.prepare",
  },
  "source.attach": {
    resource: "source",
    actors: ["owner", "agent"],
    fields: ["sku_id", "provider", "listing_ref", "exact_variant_ref", "attributes", "pack_qty", "terms", "evidence_ref", "observed_at", "expires_at"],
    write: "create",
    agentScope: "catalog.prepare",
  },
  "source.observe": {
    resource: "source",
    actors: ["owner", "agent"],
    fields: ["attributes", "pack_qty", "terms", "evidence_ref", "observed_at", "expires_at"],
    write: "update",
    agentScope: "catalog.prepare",
  },
  "source.retire": {
    resource: "source",
    actors: ["owner", "agent"],
    fields: ["reason"],
    write: "update",
    agentScope: "catalog.prepare",
  },
  "source.restore": {
    resource: "source",
    actors: ["owner"],
    fields: ["material_revision", "reason"],
    write: "update",
  },
  // Step 5.3. Owner-configurable 12/24h source monitoring cadence (S06.04a).
  "source.configure_monitor": {
    resource: "source",
    actors: ["owner"],
    fields: ["monitor_interval_hours"],
    write: "update",
  },
  // Step 5.4. Scoped autonomous website publication (S06.03a, S06.03b).
  "offer.publish_website": {
    resource: "offer",
    actors: ["owner", "agent"],
    fields: ["dry_run", "dispatch_social", "enhancer"],
    write: "update",
    agentScope: "catalog.prepare",
  },
  "credential.grant_catalog": {
    resource: "credential",
    actors: ["owner"],
    fields: ["name", "digest", "ttl_days"],
    write: "create",
    stepUp: true,
  },
  "credential.grant_mcp_oauth": {
    resource: "credential",
    actors: ["owner"],
    fields: ["client_id", "redirect_uri", "response_type", "code_challenge", "code_challenge_method", "state", "scope", "resource"],
    write: "create",
    stepUp: true,
  },
  "credential.revoke": {
    resource: "credential",
    actors: ["owner"],
    fields: ["reason"],
    write: "update",
  },
} as const satisfies Record<string, Rule>;

export type Action = keyof typeof POLICY;

export interface AccessRequest {
  action: string;
  resource: Resource;
  fields?: readonly string[];
  // Writes only.
  operationKey?: string;
  expectedRevision?: number;
}

export type DenyCode = "unauthorized" | "forbidden" | "not_found" | "invalid_request" | "paused";

export type Decision =
  | { allow: true; rule: Rule }
  | { allow: false; code: DenyCode; reason: string };

function deny(code: DenyCode, reason: string): Decision {
  return { allow: false, code, reason };
}

// Load-time check: a money rule may never list a non-owner actor, and every
// agent rule names a scope. A wrong table fails at startup, not in a request.
export function assertPolicyTable(table: Record<string, Rule>): void {
  for (const [action, rule] of Object.entries(table)) {
    if (rule.money && rule.actors.some((a) => a !== "owner")) {
      throw new Error(`money action ${action} must be owner-only`);
    }
    if (rule.money && !rule.stepUp) throw new Error(`money action ${action} needs a step-up`);
    if (rule.actors.includes("agent") && !rule.agentScope) {
      throw new Error(`agent action ${action} needs an agentScope`);
    }
    for (const field of rule.fields ?? []) {
      if (RESERVED_FIELDS.includes(field)) throw new Error(`reserved field ${field} in ${action}`);
    }
  }
}
assertPolicyTable(POLICY);

export function isExpired(principal: Principal, now: Date): boolean {
  const expires = Date.parse(principal.expiresAt);
  return !Number.isFinite(expires) || expires <= now.getTime();
}

export function authorize(
  principal: Principal | null,
  request: AccessRequest,
  now: Date = new Date(),
  table: Record<string, Rule> = POLICY,
  paused: ReadonlySet<PauseScope> = new Set(),
): Decision {
  if (principal === null || isExpired(principal, now)) return deny("unauthorized", "no live session");
  if (!(PRINCIPAL_KINDS as readonly string[]).includes(principal.kind)) {
    return deny("unauthorized", "unknown principal kind");
  }

  const rule = Object.hasOwn(table, request.action) ? table[request.action] : undefined;
  if (rule === undefined) return deny("forbidden", "unknown action");
  if (rule.resource !== request.resource.type) return deny("forbidden", "resource mismatch");
  if (!rule.actors.includes(principal.kind)) return deny("forbidden", "actor not allowed");
  if (rule.money && principal.kind !== "owner") return deny("forbidden", "money is owner-only");
  if (principal.kind === "agent" && !(rule.agentScope && principal.scopes.includes(rule.agentScope))) {
    return deny("forbidden", "outside agent scope");
  }

  if (rule.ownership && principal.kind === "customer") {
    const owner = request.resource.ownerRef;
    const creating = rule.write === "create" && owner === undefined;
    if (!creating && owner !== principal.ref) return deny("not_found", "not the owner");
  }

  for (const field of request.fields ?? []) {
    if (RESERVED_FIELDS.includes(field)) return deny("invalid_request", "identity field in body");
    if (rule.fields !== undefined && !rule.fields.includes(field)) return deny("invalid_request", "unknown field");
  }

  if (rule.write) {
    if (request.operationKey === undefined) return deny("invalid_request", "missing operation key");
    if (rule.write === "update") {
      const rev = request.expectedRevision;
      if (rev === undefined || !Number.isSafeInteger(rev) || rev < 0) {
        return deny("invalid_request", "missing expected revision");
      }
    }
  }
  for (const scope of pauseScopesFor(rule, principal)) {
    if (paused.has(scope)) return deny("paused", `paused: ${scope}`);
  }
  return { allow: true, rule };
}

// Pause scopes that stop this action for this principal. The same list is
// re-checked inside the write batch, so a pause that lands after
// authorization still stops the write.
export function pauseScopesFor(rule: Rule, principal: Principal): PauseScope[] {
  if (!rule.write || rule.obligation) return [];
  const scopes: PauseScope[] = rule.pauseScope ? [rule.pauseScope] : [];
  if ((principal.kind === "agent" || principal.kind === "service") && !scopes.includes("automation")) {
    scopes.push("automation");
  }
  return scopes;
}

// Label stored in operation_journal.actor and audit events.
export function actorLabel(principal: Principal): string {
  return `${principal.kind}:${principal.ref}`;
}
