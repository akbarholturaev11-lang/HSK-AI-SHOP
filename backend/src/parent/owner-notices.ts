// What waits for the owner is told to them at once (PLAN S05.03a, S16.03a).
//
//   - The message goes out through HSK AI's bot, which already writes to the
//     owner: nothing to connect and no chat number kept here. It is one signed
//     request with the key of the catalog snapshot, and off without it.
//   - It says what waits and the number of the order. Never the buyer, their
//     words, an address, an amount or a receipt: those stay in the panel.
//   - Read from the records themselves, so a write cannot forget to tell. What
//     HSK AI has taken is marked in the journal and never sent again; after a
//     failure the next write or the hourly turn sends it.
import { digestToken } from "../auth/credentials";
import { LIVE_REVIEW, REACHABLE } from "../orders/agent-work";
import { timedOwnerNotices } from "../reports/schedule";
import { signParentToken, type ParentSnapshotSettings } from "./snapshot";

export const OWNER_NOTICES_PATH = "/api/shop/p7/owner-notices";
const ACTOR = "service:owner_notices", ACTION = "parent.send_owner_notice";
const DAYS = 3, AT_ONCE = 20, TOKEN_SECONDS = 600, SEND_TIMEOUT_MS = 10_000;

export interface OwnerNotice { ref: string; text: string }

// One question per kind of thing: D1 joins no more than five SELECTs.
const WAITING = [
  `SELECT o.id AS ref, 'Янги буюртма: ' || o.order_ref AS text, o.created_at AS at FROM orders o
    WHERE o.order_status IN ('inquiry_submitted', 'quote_pending')`,
  // An agent has worked the price out; only the owner may send it.
  `SELECT r.id AS ref, 'Нарх тайёр. Мижозга юборишингиз кутиляпти: ' || o.order_ref AS text, r.observed_at AS at
    FROM custom_checkout_source_reviews r JOIN orders o ON o.id = r.order_id
    WHERE o.order_status IN ('inquiry_submitted', 'quote_pending') AND r.prepared_by IS NOT NULL AND ${REACHABLE} AND ${LIVE_REVIEW}`,
  `SELECT r.id AS ref, 'Мижоз тўлов чекини юборди: ' || p.order_ref AS text, r.submitted_at AS at
    FROM payment_instruction_receipts r JOIN payment_instructions p ON p.id = r.instruction_id
    WHERE r.status = 'pending_owner_verification' AND p.payment_state <> 'verified_paid'`,
  `SELECT k.id AS ref, CASE k.route WHEN 'pre_purchase_cancellation' THEN 'Мижоз буюртмани бекор қилмоқчи: ' ELSE 'Мижоз буюртма бўйича мурожаат қилди: ' END || k.order_ref AS text, k.created_at AS at
    FROM return_cases k WHERE k.status = 'active' AND k.actor_ref = k.authorized_customer_ref`,
  `SELECT s.id AS ref, 'Мижоз савол ёзди.' AS text, s.created_at AS at FROM support_cases s WHERE s.status = 'open'`,
  `SELECT a.id AS ref, a.title AS text, a.created_at AS at FROM owner_alerts a WHERE a.state = 'OPEN' AND a.severity <> 'routine'`,
];

const markOf = (ref: string) => `owner_notice:${ref}`;

async function waiting(db: D1Database, now: Date): Promise<OwnerNotice[]> {
  const since = new Date(now.getTime() - DAYS * 86_400_000).toISOString();
  const found = await db.batch<OwnerNotice>(WAITING.map((sql) => db.prepare(`SELECT ref, text FROM (${sql}) w
    WHERE w.at >= ? AND NOT EXISTS (SELECT 1 FROM operation_journal j WHERE j.operation_key = 'owner_notice:' || w.ref)
    ORDER BY w.at, w.ref LIMIT ${AT_ONCE}`).bind(since)));
  return found.flatMap((r) => r.results).slice(0, AT_ONCE).map((r) => ({ ref: r.ref, text: Array.from(r.text).slice(0, 200).join("") }));
}

async function toldAlready(db: D1Database, refs: readonly string[]): Promise<ReadonlySet<string>> {
  if (refs.length === 0) return new Set();
  const { results } = await db.prepare("SELECT resource_id AS ref FROM operation_journal WHERE operation_key IN (SELECT 'owner_notice:' || value FROM json_each(?))")
    .bind(JSON.stringify(refs)).all<{ ref: string }>();
  return new Set(results.map((r) => r.ref));
}

// `timed` is for the hourly turn: reports and what has waited too long.
export async function sendOwnerNotices(
  db: D1Database, settings: ParentSnapshotSettings | null, options: { shopOrigin: string; now: Date; timed?: boolean; fetch?: typeof fetch },
): Promise<"off" | "nothing" | "sent" | "unavailable"> {
  if (settings === null) return "off";
  const notices = [...await waiting(db, options.now),
    ...(options.timed ? await timedOwnerNotices(db, options.now, (refs) => toldAlready(db, refs)) : [])].slice(0, AT_ONCE);
  if (notices.length === 0) return "nothing";
  const at = Math.floor(options.now.getTime() / 1000);
  const token = await signParentToken(settings.signingKey, {
    iss: options.shopOrigin, aud: settings.parentOrigin, purpose: "owner_notices", jti: crypto.randomUUID(),
    iat: at, exp: at + TOKEN_SECONDS, notices,
  });
  try {
    const response = await (options.fetch ?? fetch)(`${settings.parentOrigin}${OWNER_NOTICES_PATH}`, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ notices: token }),
    });
    const body = response.status === 200 ? await response.json().catch(() => null) as { ok?: unknown } | null : null;
    // HSK AI remembers what it has told, so an answer lost here repeats nothing.
    if (body?.ok !== true) return "unavailable";
  } catch {
    return "unavailable";
  }
  await db.batch(await Promise.all(notices.map(async (n) => db.prepare(`INSERT INTO operation_journal
      (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision, created_at)
      VALUES (?, ?, ?, ?, 'owner_notice', ?, 0, 1, ?) ON CONFLICT (operation_key) DO NOTHING`)
    .bind(markOf(n.ref), ACTOR, ACTION, await digestToken(n.text), n.ref, options.now.toISOString()))));
  return "sent";
}
