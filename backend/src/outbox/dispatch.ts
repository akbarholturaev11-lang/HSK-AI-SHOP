// Step 3.5. Shared dispatch queue (PLAN S13.03a; design.md §8).
//
// Outbox events (written only by winning operations, step 3.4) are planned
// once into deliveries: one per event, recipient and channel. A run then
//   1. marks sends stuck past the timeout as UNKNOWN (a crash or restart
//      never resends: the first send may have reached the provider);
//   2. asks each channel's provider about UNKNOWN deliveries by their stable
//      key and settles only on a clear answer;
//   3. plans new events;
//   4. claims due deliveries, commits the claim, and only then calls the
//      provider, outside any database batch, with a timeout.
// Every read is bounded and served by a partial index, so a run never scans
// the whole table. Every transition is a compare-and-set on revision; while
// sending, the claim token fences late or duplicate completions.
//
// No channel sender is registered yet: Telegram, the website inbox and
// publication bring theirs with their own tasks. Until then deliveries wait
// as PENDING and nothing is sent.
import { EVENT_TYPES } from "../operations";
import { quarantinedSql, WORKERS_LOCKED_SQL } from "../recovery/gates";
import { SHOP_CUSTOMER_NOTICE_SOURCE } from "../notifications/sources";
import { CUSTOM_SOURCING_EVENT } from "./custom-sourcing";

export const CHANNELS = ["telegram", "web", "instagram"] as const;
export type Channel = (typeof CHANNELS)[number];

export interface Target {
  recipient: string;
  channel: Channel;
}

export interface OutboxEventRow {
  id: number;
  operation_key: string;
  event_type: string;
  resource_type: string;
  resource_id: string;
  payload: string;
}

export type Resolver = (event: OutboxEventRow) => readonly Target[] | Promise<readonly Target[]>;

// Who hears about each event. Every event type must have an entry, even an
// empty one, so an event is never left unplanned. A pause change notifies
// nobody yet; the owner Telegram notice comes with the Telegram channel.
export const RESOLVERS: Record<string, Resolver> = {
  "shop.pause_changed": () => [],
  "customer_identity.reconcile_requested": () => [],
  "customer_identity.reconciled": () => [],
  "payment.funds_confirmed": () => [],
  "procurement.preparation_ready": () => [],
  "marketing.publish_requested": () => [],
  [SHOP_CUSTOMER_NOTICE_SOURCE]: () => [], // handled only by the dedicated projector, never by generic planning
};

export interface Delivery {
  id: string;
  event_id: number;
  recipient: string;
  channel: Channel;
  operation_key: string;
  attempts: number;
  max_attempts: number;
  revision: number;
  event_type: string;
  resource_type: string;
  resource_id: string;
  payload: string;
}

export type SendOutcome =
  | { status: "sent"; receipt: string }
  | { status: "retryable"; code: string; retryAfterMs?: number }
  | { status: "suppressed"; code: string }
  | { status: "failed"; code: string };

export type LookupOutcome = { status: "sent"; receipt: string } | { status: "not_sent" } | { status: "unknown" };

export interface Sender {
  // Must pass delivery.operation_key to the provider as its idempotency key
  // where the provider supports one.
  send(delivery: Delivery, signal: AbortSignal): Promise<SendOutcome>;
  // Finds a delivery at the provider by its operation key.
  lookup(delivery: Delivery, signal: AbortSignal): Promise<LookupOutcome>;
}

export interface DispatchOptions {
  senders: Partial<Record<Channel, Sender>>;
  resolvers?: Record<string, Resolver>;
  // Re-checked just before a send (consent, deletion, still relevant).
  // A false answer suppresses the delivery; it is never sent.
  eligible?: (delivery: Delivery) => boolean | Promise<boolean>;
  now?: Date;
  batch?: number;
  sendTimeoutMs?: number;
  stuckAfterMs?: number;
  // Scope a channel worker to its owned, already planned event family.
  existingEventTypes?: readonly string[];
}

export const DEFAULT_BATCH = 25;
export const DEFAULT_SEND_TIMEOUT_MS = 10_000;
export const DEFAULT_STUCK_AFTER_MS = 5 * 60_000;
const BACKOFF_BASE_MS = 30_000;
const BACKOFF_CAP_MS = 60 * 60_000;

// 30 s, 1 min, 2 min, ... capped at 1 h.
export function backoffMs(attempts: number): number {
  return Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1));
}

for (const type of EVENT_TYPES) {
  if (!(type in RESOLVERS)) throw new Error(`event type ${type} has no resolver`);
}

const iso = (d: Date) => d.toISOString();
const later = (d: Date, ms: number) => new Date(d.getTime() + ms);
const ERROR_CODE = /^[a-z][a-z0-9_]{0,63}$/;
const safeCode = (code: string) => (ERROR_CODE.test(code) ? code : "provider_error");
const RECEIPT = /^[A-Za-z0-9_.:-]{1,128}$/;

function randomId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return prefix + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function deliveryKey(eventId: number, t: Target): Promise<string> {
  const data = new TextEncoder().encode(`${eventId}|${t.recipient}|${t.channel}`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return `dlk_${[...hash].slice(0, 20).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

// ------------------------------------------------------------------ planning

export async function planDeliveries(
  db: D1Database,
  resolvers: Record<string, Resolver>,
  now: Date,
  limit: number,
): Promise<number> {
  const events = await db
    .prepare(
      "SELECT id, operation_key, event_type, resource_type, resource_id, payload FROM outbox_events WHERE planned_at IS NULL AND event_type NOT IN (?, ?) ORDER BY id LIMIT ?",
    )
    .bind(CUSTOM_SOURCING_EVENT, SHOP_CUSTOMER_NOTICE_SOURCE, limit)
    .all<OutboxEventRow>();
  let planned = 0;
  for (const event of events.results) {
    const resolve = resolvers[event.event_type];
    if (resolve === undefined) throw new Error(`no resolver for ${event.event_type}`);
    const targets = await resolve(event);
    const statements: D1PreparedStatement[] = [];
    for (const t of targets) {
      if (!(CHANNELS as readonly string[]).includes(t.channel)) throw new Error("unknown channel");
      statements.push(
        db
          .prepare(
            "INSERT OR IGNORE INTO dispatch_deliveries (id, event_id, recipient, channel, operation_key, next_attempt_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          )
          .bind(randomId("dl_"), event.id, t.recipient, t.channel, await deliveryKey(event.id, t), iso(now), iso(now), iso(now)),
      );
    }
    statements.push(
      db.prepare("UPDATE outbox_events SET planned_at = ? WHERE id = ? AND planned_at IS NULL").bind(iso(now), event.id),
    );
    await db.batch(statements);
    planned += 1;
  }
  return planned;
}

// --------------------------------------------------------------- transitions

const DELIVERY_SELECT = `SELECT d.id, d.event_id, d.recipient, d.channel, d.operation_key, d.attempts, d.max_attempts, d.revision,
  e.event_type, e.resource_type, e.resource_id, e.payload
  FROM dispatch_deliveries d JOIN outbox_events e ON e.id = d.event_id`;

function inList(channels: readonly Channel[]): string {
  return channels.map(() => "?").join(", ");
}

export async function dueDeliveries(db: D1Database, channels: readonly Channel[], now: Date, limit: number,
  eventTypes?: readonly string[],
): Promise<Delivery[]> {
  if (channels.length === 0 || eventTypes?.length === 0) return [];
  const extra = eventTypes ? ` AND e.event_type IN (${eventTypes.map(() => "?").join(", ")})` : "";
  const rows = await db
    .prepare(
      // Step 3.8: no new send while a restore keeps workers locked, and never
      // for a quarantined delivery. Reconciling UNKNOWN deliveries goes on.
      `${DELIVERY_SELECT} WHERE d.state = 'PENDING' AND d.next_attempt_at <= ? AND d.channel IN (${inList(channels)})
       AND NOT ${WORKERS_LOCKED_SQL} AND NOT ${quarantinedSql("delivery", "d.id")}${extra} ORDER BY d.next_attempt_at, d.id LIMIT ?`,
    )
    .bind(iso(now), ...channels, ...(eventTypes ?? []), limit)
    .all<Delivery>();
  return rows.results;
}

// PENDING -> SENDING. Returns the claim token, or null if another run won.
export async function claim(db: D1Database, d: Delivery, now: Date): Promise<string | null> {
  const token = randomId("clm_");
  const res = await db
    .prepare(
      "UPDATE dispatch_deliveries SET state = 'SENDING', claim_token = ?, sending_since = ?, attempts = attempts + 1, revision = revision + 1, updated_at = ? WHERE id = ? AND state = 'PENDING' AND revision = ?",
    )
    .bind(token, iso(now), iso(now), d.id, d.revision)
    .run();
  return res.meta.changes === 1 ? token : null;
}

export async function suppress(db: D1Database, d: Delivery, now: Date): Promise<boolean> {
  const res = await db
    .prepare(
      "UPDATE dispatch_deliveries SET state = 'SUPPRESSED', last_error_code = 'not_eligible', revision = revision + 1, updated_at = ? WHERE id = ? AND state = 'PENDING' AND revision = ?",
    )
    .bind(iso(now), d.id, d.revision)
    .run();
  return res.meta.changes === 1;
}

export type Completion = SendOutcome | { status: "unknown"; code: "timeout" | "exception" };

// SENDING -> SENT | PENDING | FAILED | UNKNOWN, only for the holder of the
// claim. A completion after the claim was fenced changes nothing.
export async function complete(db: D1Database, d: Delivery, token: string, outcome: Completion, now: Date): Promise<boolean> {
  const attempts = d.attempts + 1;
  const fence = "WHERE id = ? AND state = 'SENDING' AND claim_token = ?";
  const clear = "claim_token = NULL, sending_since = NULL, revision = revision + 1, updated_at = ?";
  let stmt: D1PreparedStatement;
  if (outcome.status === "sent" && RECEIPT.test(outcome.receipt)) {
    stmt = db
      .prepare(`UPDATE dispatch_deliveries SET state = 'SENT', provider_receipt_ref = ?, sent_at = ?, last_error_code = NULL, ${clear} ${fence}`)
      .bind(outcome.receipt, iso(now), iso(now), d.id, token);
  } else if (outcome.status === "sent") {
    // A success without a usable receipt cannot be verified later.
    stmt = db
      .prepare(`UPDATE dispatch_deliveries SET state = 'UNKNOWN', last_error_code = 'bad_receipt', ${clear} ${fence}`)
      .bind(iso(now), d.id, token);
  } else if (outcome.status === "suppressed") {
    stmt = db
      .prepare(`UPDATE dispatch_deliveries SET state = 'SUPPRESSED', last_error_code = ?, ${clear} ${fence}`)
      .bind(safeCode(outcome.code), iso(now), d.id, token);
  } else if (outcome.status === "retryable" && attempts < d.max_attempts) {
    stmt = db
      .prepare(`UPDATE dispatch_deliveries SET state = 'PENDING', next_attempt_at = ?, last_error_code = ?, ${clear} ${fence}`)
      .bind(iso(later(now, Math.max(backoffMs(attempts), Math.min(7 * 24 * 60 * 60 * 1_000, outcome.retryAfterMs ?? 0)))), safeCode(outcome.code), iso(now), d.id, token);
  } else if (outcome.status === "retryable" || outcome.status === "failed") {
    stmt = db
      .prepare(`UPDATE dispatch_deliveries SET state = 'FAILED', last_error_code = ?, ${clear} ${fence}`)
      .bind(safeCode(outcome.code), iso(now), d.id, token);
  } else {
    stmt = db
      .prepare(`UPDATE dispatch_deliveries SET state = 'UNKNOWN', last_error_code = ?, ${clear} ${fence}`)
      .bind(outcome.code, iso(now), d.id, token);
  }
  return (await stmt.run()).meta.changes === 1;
}

// SENDING rows older than the timeout became orphans (crash, restart,
// lost worker). They go to UNKNOWN, never back to PENDING.
export async function expireStuck(db: D1Database, now: Date, stuckAfterMs: number, limit: number,
  scope?: { channels: readonly Channel[]; eventTypes: readonly string[] },
): Promise<number> {
  if (scope && (!scope.channels.length || !scope.eventTypes.length)) return 0;
  const extra = scope ? ` AND channel IN (${inList(scope.channels)}) AND event_id IN
    (SELECT id FROM outbox_events WHERE event_type IN (${scope.eventTypes.map(() => "?").join(", ")}))` : "";
  const res = await db
    .prepare(
      `UPDATE dispatch_deliveries SET state = 'UNKNOWN', last_error_code = 'interrupted', claim_token = NULL, sending_since = NULL, revision = revision + 1, updated_at = ?
       WHERE id IN (SELECT id FROM dispatch_deliveries WHERE state = 'SENDING' AND sending_since <= ?${extra} ORDER BY sending_since, id LIMIT ?)`,
    )
    .bind(iso(now), iso(later(now, -stuckAfterMs)), ...(scope?.channels ?? []), ...(scope?.eventTypes ?? []), limit)
    .run();
  return res.meta.changes;
}

// UNKNOWN -> SENT (provider confirms, with receipt) or PENDING/FAILED
// (provider confirms it was not sent). "unknown" keeps holding.
export async function settleUnknown(db: D1Database, d: Delivery, answer: LookupOutcome, now: Date): Promise<boolean> {
  const fence = "WHERE id = ? AND state = 'UNKNOWN' AND revision = ?";
  let stmt: D1PreparedStatement;
  if (answer.status === "sent" && RECEIPT.test(answer.receipt)) {
    stmt = db
      .prepare(`UPDATE dispatch_deliveries SET state = 'SENT', provider_receipt_ref = ?, sent_at = ?, last_error_code = NULL, revision = revision + 1, updated_at = ? ${fence}`)
      .bind(answer.receipt, iso(now), iso(now), d.id, d.revision);
  } else if (answer.status === "not_sent") {
    const retry = d.attempts < d.max_attempts;
    stmt = db
      .prepare(
        `UPDATE dispatch_deliveries SET state = ?, next_attempt_at = ?, last_error_code = 'not_delivered', revision = revision + 1, updated_at = ? ${fence}`,
      )
      .bind(retry ? "PENDING" : "FAILED", iso(now), iso(now), d.id, d.revision);
  } else {
    // Still unknown: hold, and move to the back of the queue.
    stmt = db
      .prepare(`UPDATE dispatch_deliveries SET revision = revision + 1, updated_at = ? ${fence}`)
      .bind(iso(now), d.id, d.revision);
  }
  return (await stmt.run()).meta.changes === 1;
}

async function withTimeout<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T | "timeout"> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve("timeout");
    }, ms);
  });
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------- run

export interface DispatchSummary {
  expired: number;
  reconciled: number;
  planned: number;
  sent: number;
  retried: number;
  failed: number;
  unknown: number;
  suppressed: number;
}

export async function runDispatch(db: D1Database, opts: DispatchOptions): Promise<DispatchSummary> {
  const now = opts.now ?? new Date();
  const batch = opts.batch ?? DEFAULT_BATCH;
  const timeoutMs = opts.sendTimeoutMs ?? DEFAULT_SEND_TIMEOUT_MS;
  const channels = CHANNELS.filter((c) => opts.senders[c] !== undefined);
  const summary: DispatchSummary = { expired: 0, reconciled: 0, planned: 0, sent: 0, retried: 0, failed: 0, unknown: 0, suppressed: 0 };

  const eventTypes = opts.existingEventTypes;
  if (eventTypes?.length === 0) return summary;
  summary.expired = await expireStuck(db, now, opts.stuckAfterMs ?? DEFAULT_STUCK_AFTER_MS, batch,
    eventTypes ? { channels, eventTypes } : undefined);

  if (channels.length > 0) {
    const extra = eventTypes ? ` AND e.event_type IN (${eventTypes.map(() => "?").join(", ")})` : "";
    const unknown = await db
      .prepare(`${DELIVERY_SELECT} WHERE d.state = 'UNKNOWN' AND d.channel IN (${inList(channels)})${extra} ORDER BY d.updated_at, d.id LIMIT ?`)
      .bind(...channels, ...(eventTypes ?? []), batch)
      .all<Delivery>();
    for (const d of unknown.results) {
      const sender = opts.senders[d.channel];
      if (sender === undefined) continue;
      let answer: LookupOutcome;
      try {
        const got = await withTimeout(timeoutMs, (signal) => sender.lookup(d, signal));
        answer = got === "timeout" ? { status: "unknown" } : got;
      } catch {
        answer = { status: "unknown" };
      }
      if ((await settleUnknown(db, d, answer, now)) && answer.status !== "unknown") summary.reconciled += 1;
    }
  }

  if (!eventTypes) summary.planned = await planDeliveries(db, opts.resolvers ?? RESOLVERS, now, batch);

  for (const d of await dueDeliveries(db, channels, now, batch, eventTypes)) {
    const sender = opts.senders[d.channel];
    if (sender === undefined) continue;
    if (opts.eligible && !(await opts.eligible(d))) {
      if (await suppress(db, d, now)) summary.suppressed += 1;
      continue;
    }
    const token = await claim(db, d, now);
    if (token === null) continue;
    // The claim is committed: from here a crash leaves SENDING, which the
    // next run turns into UNKNOWN rather than a second send.
    let outcome: Completion;
    try {
      const got = await withTimeout(timeoutMs, (signal) => sender.send(d, signal));
      outcome = got === "timeout" ? { status: "unknown", code: "timeout" } : got;
    } catch {
      outcome = { status: "unknown", code: "exception" };
    }
    await complete(db, d, token, outcome, now);
    if (outcome.status === "sent") summary.sent += 1;
    else if (outcome.status === "unknown") summary.unknown += 1;
    else if (outcome.status === "suppressed") summary.suppressed += 1;
    else if (outcome.status === "retryable" && d.attempts + 1 < d.max_attempts) summary.retried += 1;
    else summary.failed += 1;
  }
  return summary;
}
