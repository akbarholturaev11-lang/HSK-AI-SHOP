// S04.01k. One support case per message: the buyer writes on the site or in a
// paired private bot chat, the owner answers in the panel, and the buyer reads
// the answer in the same place. No live chat and no promised response time.
import type {
  CustomerSupportCase, CustomerSupportList, OwnerSupportAnswer, OwnerSupportCase, OwnerSupportList, SupportStatus,
} from "@hsk-ai-shop/shared";
import { payloadHash } from "../auth/operator";
import { actorLabel, authorize, type Principal } from "../auth/policy";
import type { DependentInsert } from "../db";
import { runCreate, runUpdate } from "../operations";

const PAGE = 50;
// Enough for a real conversation, too few to fill the owner's list.
const MAX_OPEN_CASES = 10;

type CaseRow = {
  id: string; customer_id: string; order_ref: string | null; channel: "web" | "telegram"; message: string;
  status: SupportStatus; reply: string | null; replied_at: string | null; created_at: string; revision: number;
  customer_status: "active" | "restricted" | "deleted";
};
const SELECT = `SELECT s.id, s.customer_id, s.order_ref, s.channel, s.message, s.status, s.reply, s.replied_at,
  s.created_at, s.revision, c.status AS customer_status FROM support_cases s JOIN customers c ON c.id = s.customer_id`;

const customerView = (row: CaseRow): CustomerSupportCase => ({
  id: row.id, order_ref: row.order_ref, message: row.message, status: row.status,
  reply: row.reply, replied_at: row.replied_at, created_at: row.created_at,
});
const ownerView = (row: CaseRow): OwnerSupportCase => ({
  ...customerView(row), revision: row.revision, channel: row.channel, customer_status: row.customer_status,
});

export async function listOwnSupportCases(db: D1Database, customerId: string): Promise<CustomerSupportList> {
  const rows = await db.prepare(`${SELECT} WHERE s.customer_id = ? ORDER BY s.created_at DESC, s.id DESC LIMIT ?`)
    .bind(customerId, PAGE + 1).all<CaseRow>();
  return { cases: rows.results.slice(0, PAGE).map(customerView), has_more: rows.results.length > PAGE };
}

export type SupportCreateResult =
  | { outcome: "applied" | "replayed"; case: CustomerSupportCase }
  | { outcome: "forbidden" | "not_found" | "revoked" | "key_reused" | "too_many" };

export async function createSupportCase(db: D1Database, p: Principal, input: {
  key: string; message: string; orderRef?: string | undefined; channel?: "web" | "telegram";
}, now = new Date()): Promise<SupportCreateResult> {
  const decision = authorize(p, { action: "support.create", resource: { type: "support" }, operationKey: input.key,
    fields: input.orderRef === undefined ? ["message"] : ["message", "order_ref"] }, now);
  if (!decision.allow) return { outcome: decision.code === "unauthorized" ? "revoked" : "forbidden" };
  return insertCase(db, { customerId: p.ref, actor: actorLabel(p), credentialId: p.credentialId, ...input }, now);
}

/** A message from a private chat already paired to this buyer. The chat itself
 *  is the proof, so there is no browser credential to check. */
export function createPairedChatCase(db: D1Database, input: { customerId: string; updateId: string; message: string }, now = new Date()) {
  return insertCase(db, { customerId: input.customerId, actor: `customer:${input.customerId}`, credentialId: null,
    key: `tg-support-${input.updateId.padStart(6, "0")}`, message: input.message, channel: "telegram" }, now);
}

async function insertCase(db: D1Database, input: {
  customerId: string; actor: string; credentialId: string | null; key: string; message: string;
  orderRef?: string | undefined; channel?: "web" | "telegram";
}, now: Date): Promise<SupportCreateResult> {
  const channel = input.channel ?? "web";
  if (input.orderRef !== undefined) {
    const own = await db.prepare("SELECT 1 FROM orders WHERE order_ref = ? AND customer_id = ?")
      .bind(input.orderRef, input.customerId).first();
    if (own === null) return { outcome: "not_found" };
  }
  const operation = { key: input.key, actor: input.actor, action: "support.create",
    payloadHash: await payloadHash("support.create", input.customerId, { message: input.message, order_ref: input.orderRef ?? null, channel }) };
  const open = await db.prepare(`SELECT COUNT(*) AS n FROM support_cases WHERE customer_id = ? AND status <> 'resolved'
    AND operation_key <> ?`).bind(input.customerId, input.key).first<{ n: number }>();
  if ((open?.n ?? 0) >= MAX_OPEN_CASES) return { outcome: "too_many" };
  const at = now.toISOString();
  const id = `sup_${crypto.randomUUID().replace(/-/g, "")}`;
  const result = await runCreate(db, {
    table: "support_cases", id, operation, credentialId: input.credentialId, resourceType: "support", audit: { channel },
    values: { customer_id: input.customerId, operation_key: input.key, order_ref: input.orderRef ?? null, channel,
      // The list shows the message itself; the column only needs a short label.
      subject: input.message.replace(/\s+/g, " ").slice(0, 80), message: input.message, status: "open", created_at: at, updated_at: at },
  });
  if (result.outcome !== "applied" && result.outcome !== "replayed") {
    return { outcome: result.outcome === "key_reused" ? "key_reused" : "revoked" };
  }
  const row = await db.prepare(`${SELECT} WHERE s.id = ? AND s.customer_id = ?`).bind(result.id, input.customerId).first<CaseRow>();
  return row === null ? { outcome: "not_found" } : { outcome: result.outcome, case: customerView(row) };
}

export async function listSupportCases(db: D1Database, view: "open" | "resolved"): Promise<OwnerSupportList> {
  const [rows, open] = await Promise.all([
    // Unanswered first and oldest first, so nobody waits behind newer messages.
    db.prepare(`${SELECT} WHERE s.status ${view === "open" ? "<>" : "="} 'resolved'
      ORDER BY ${view === "open" ? "s.status = 'open' DESC, s.created_at ASC, s.id ASC" : "s.updated_at DESC, s.id DESC"} LIMIT ?`)
      .bind(PAGE + 1).all<CaseRow>(),
    db.prepare("SELECT COUNT(*) AS n FROM support_cases WHERE status <> 'resolved'").first<{ n: number }>(),
  ]);
  return { cases: rows.results.slice(0, PAGE).map(ownerView), has_more: rows.results.length > PAGE, open_count: open?.n ?? 0 };
}

export type SupportAnswerResult =
  | { outcome: "applied" | "replayed"; case: OwnerSupportCase }
  | { outcome: "unauthorized" | "forbidden" | "not_found" | "conflict" | "key_reused" | "paused" };

export async function answerSupportCase(db: D1Database, p: Principal, input: {
  key: string; id: string; body: OwnerSupportAnswer;
}, now = new Date()): Promise<SupportAnswerResult> {
  const { expected_revision, status, reply } = input.body;
  const decision = authorize(p, { action: "support.answer", resource: { type: "support" }, operationKey: input.key,
    expectedRevision: expected_revision, fields: reply === undefined ? ["status"] : ["status", "reply"] }, now);
  if (!decision.allow) return { outcome: decision.code === "unauthorized" ? "unauthorized" : "forbidden" };
  const read = () => db.prepare(`${SELECT} WHERE s.id = ?`).bind(input.id).first<CaseRow>();
  const before = await read();
  if (before === null) return { outcome: "not_found" };
  const at = now.toISOString();
  // The notice names no question and no answer: those stay on the buyer's page.
  const notice: DependentInsert[] = reply === undefined || before.customer_status === "deleted" ? [] : [{
    table: "customer_inbox_notifications",
    values: {
      id: `inb_${crypto.randomUUID().replace(/-/g, "")}`, customer_id: before.customer_id,
      event_key: `support:${before.id}:${expected_revision + 1}`, event_type: "support.answered", category: "orders",
      title_tj: "Ба саволи шумо ҷавоб дода шуд", body_tj: "Ҷавобро дар бахши «Кумак» хонед.",
      title_ru: "На ваш вопрос ответили", body_ru: "Прочитайте ответ в разделе «Поддержка».",
      target_route: "/support", target_resource_type: "support_case", target_resource_id: before.id, created_at: at,
    },
  }];
  const result = await runUpdate(db, {
    table: "support_cases", id: before.id, expectedRevision: expected_revision, credentialId: p.credentialId,
    operation: { key: input.key, actor: actorLabel(p), action: "support.answer",
      payloadHash: await payloadHash("support.answer", before.id, input.body) },
    set: { status, updated_at: at, ...(reply === undefined ? {} : { reply, replied_at: at }) },
    resourceType: "support", audit: { status, replied: reply === undefined ? 0 : 1 }, rows: notice,
  });
  switch (result.outcome) {
    case "applied": case "replayed": {
      const row = await read();
      return row === null ? { outcome: "not_found" } : { outcome: result.outcome, case: ownerView(row) };
    }
    case "revoked": return { outcome: "unauthorized" };
    case "step_up_required": return { outcome: "forbidden" };
    default: return { outcome: result.outcome };
  }
}
