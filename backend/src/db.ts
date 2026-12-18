// Step 2.5. Guarded write primitive for D1 (PLAN S13.01a atomic guards).
//
// One D1 batch runs as one transaction. The batch:
//   1. advances the target row only if its revision still matches;
//   2. records the operation in operation_journal only if step 1 won;
//   3. writes dependent rows only if step 1 won.
// Steps 2 and 3 use INSERT ... SELECT ... WHERE EXISTS(<won>), so a losing
// guard commits zero dependent rows, with no reliance on changes() ordering.
//
// A guarded table must have columns: id TEXT, revision INTEGER and
// last_operation_key TEXT.
//
// Step 3.1: when a credential made the request, step 1 also requires that
// credential to be unrevoked and unexpired at commit time, so a revocation
// that lands between authorization and write still stops the write.

import { operationKeySchema } from "@hsk-ai-shop/shared";

const IDENTIFIER = /^[a-z][a-z0-9_]{0,62}$/;

function ident(name: string): string {
  if (!IDENTIFIER.test(name)) throw new Error(`unsafe identifier: ${name}`);
  return name;
}

export type SqlValue = string | number | null;

export interface DependentInsert {
  table: string;
  values: Record<string, SqlValue>;
}

export interface GuardedWrite {
  table: string;
  id: string;
  expectedRevision: number;
  operation: { key: string; actor: string; action: string; payloadHash: string };
  // Credential that made the request. null only for an internal job with no
  // caller credential; it must be passed explicitly so it is never forgotten.
  credentialId: string | null;
  // Step 3.2. Owner pause scopes that stop this write. Checked inside step 1.
  pauseScopes?: readonly string[];
  // Step 3.2. Passkey step-up receipt for this exact request. Must match the
  // session credential, action and payload hash; consumed by the same batch.
  stepUpReceiptId?: string;
  set?: Record<string, SqlValue>;
  dependents?: DependentInsert[];
}

export type GuardedResult =
  | { outcome: "applied"; revision: number }
  | { outcome: "replayed"; revision: number }
  | { outcome: "conflict" }
  | { outcome: "revoked" }
  | { outcome: "paused" }
  | { outcome: "step_up_required" }
  | { outcome: "key_reused" };

interface JournalRow {
  payload_hash: string;
  actor: string;
  action: string;
  resource_type: string;
  resource_id: string;
  result_revision: number;
}

async function priorResult(db: D1Database, w: GuardedWrite): Promise<GuardedResult | null> {
  const row = await db
    .prepare(
      "SELECT payload_hash, actor, action, resource_type, resource_id, result_revision FROM operation_journal WHERE operation_key = ?",
    )
    .bind(w.operation.key)
    .first<JournalRow>();
  if (row === null) return null;
  const same =
    row.payload_hash === w.operation.payloadHash &&
    row.actor === w.operation.actor &&
    row.action === w.operation.action &&
    row.resource_type === w.table &&
    row.resource_id === w.id;
  // A repeat returns its prior result. A changed payload under the same key
  // conflicts and has no effect (design.md, common implementation contract).
  return same ? { outcome: "replayed", revision: row.result_revision } : { outcome: "key_reused" };
}

// SQLite reports a duplicate operation_journal key as a UNIQUE failure on its
// primary key column; some D1 layers phrase it as a PRIMARY KEY failure.
const JOURNAL_KEY_CONFLICT =
  /(UNIQUE|PRIMARY KEY) constraint failed: operation_journal\.operation_key/;

function isJournalKeyConflict(err: unknown): boolean {
  for (let e: unknown = err; e instanceof Error; e = e.cause) {
    if (JOURNAL_KEY_CONFLICT.test(e.message)) return true;
  }
  return false;
}

const RECEIPT_WHERE =
  "id = ? AND session_credential_id = ? AND action = ? AND payload_hash = ? AND consumed_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const RECEIPT_SQL = `SELECT 1 FROM step_up_receipts WHERE ${RECEIPT_WHERE}`;

async function credentialLive(db: D1Database, id: string): Promise<boolean> {
  const row = await db
    .prepare(
      "SELECT 1 AS ok FROM auth_credentials WHERE id = ? AND revoked_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
    )
    .bind(id)
    .first<{ ok: number }>();
  return row !== null;
}

export async function guardedWrite(db: D1Database, w: GuardedWrite): Promise<GuardedResult> {
  // Reject a malformed key before any database call.
  if (!operationKeySchema.safeParse(w.operation.key).success) {
    throw new Error("invalid operation key");
  }
  if (!Number.isSafeInteger(w.expectedRevision) || w.expectedRevision < 0) {
    throw new Error("expectedRevision must be a non-negative integer");
  }
  const prior = await priorResult(db, w);
  if (prior !== null) return prior;

  const table = ident(w.table);
  const next = w.expectedRevision + 1;
  const setEntries = Object.entries(w.set ?? {});
  for (const [column] of setEntries) {
    if (["id", "revision", "last_operation_key"].includes(column)) {
      throw new Error(`column ${column} is managed by the guard`);
    }
  }
  const setSql = setEntries.map(([column]) => `, ${ident(column)} = ?`).join("");
  const live = w.credentialId === null
    ? ""
    : " AND EXISTS (SELECT 1 FROM auth_credentials WHERE id = ? AND revoked_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";
  const liveParams: SqlValue[] = w.credentialId === null ? [] : [w.credentialId];
  const pauses = w.pauseScopes ?? [];
  const notPaused = pauses.length === 0
    ? ""
    : ` AND NOT EXISTS (SELECT 1 FROM shop_pauses WHERE active = 1 AND id IN (${pauses.map(() => "?").join(", ")}))`;
  if (w.stepUpReceiptId !== undefined && w.credentialId === null) {
    throw new Error("a step-up needs a session credential");
  }
  const receiptCheck = w.stepUpReceiptId === undefined ? "" : ` AND EXISTS (${RECEIPT_SQL})`;
  const receiptParams: SqlValue[] = w.stepUpReceiptId === undefined
    ? []
    : [w.stepUpReceiptId, w.credentialId, w.operation.action, w.operation.payloadHash];
  const won = `EXISTS (SELECT 1 FROM ${table} WHERE id = ? AND revision = ? AND last_operation_key = ?)`;
  const wonParams: SqlValue[] = [w.id, next, w.operation.key];

  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE ${table} SET revision = ?, last_operation_key = ?${setSql} WHERE id = ? AND revision = ?${live}${notPaused}${receiptCheck}`,
      )
      .bind(
        next,
        w.operation.key,
        ...setEntries.map(([, v]) => v),
        w.id,
        w.expectedRevision,
        ...liveParams,
        ...pauses,
        ...receiptParams,
      ),
    db
      .prepare(
        `INSERT INTO operation_journal (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision)
         SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ${won}`,
      )
      .bind(
        w.operation.key,
        w.operation.actor,
        w.operation.action,
        w.operation.payloadHash,
        table,
        w.id,
        w.expectedRevision,
        next,
        ...wonParams,
      ),
  ];
  if (w.stepUpReceiptId !== undefined) {
    statements.push(
      db
        .prepare(`UPDATE step_up_receipts SET consumed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND consumed_at IS NULL AND ${won}`)
        .bind(w.stepUpReceiptId, ...wonParams),
    );
  }
  for (const dep of w.dependents ?? []) {
    const cols = Object.keys(dep.values).map(ident);
    if (cols.length === 0) throw new Error("dependent insert needs at least one column");
    statements.push(
      db
        .prepare(
          `INSERT INTO ${ident(dep.table)} (${cols.join(", ")}) SELECT ${cols.map(() => "?").join(", ")} WHERE ${won}`,
        )
        .bind(...Object.values(dep.values), ...wonParams),
    );
  }

  let results: D1Result[];
  try {
    results = await db.batch(statements);
  } catch (err) {
    // Same-key race: both callers passed priorResult() before either
    // committed. The winner set revision = next and last_operation_key = key,
    // so the loser's EXISTS guard is true and its journal insert hits the
    // primary key. The failed batch rolls back as a whole; report the
    // winner's result instead of the constraint error.
    if (!isJournalKeyConflict(err)) throw err;
    return (await priorResult(db, w)) ?? { outcome: "conflict" };
  }
  if ((results[0]?.meta.changes ?? 0) === 1) return { outcome: "applied", revision: next };
  // Lost the guard. If the same key won concurrently, return its result.
  const after = await priorResult(db, w);
  if (after !== null) return after;
  if (w.credentialId !== null && !(await credentialLive(db, w.credentialId))) {
    return { outcome: "revoked" };
  }
  if (pauses.length > 0) {
    const row = await db
      .prepare(`SELECT 1 AS p FROM shop_pauses WHERE active = 1 AND id IN (${pauses.map(() => "?").join(", ")})`)
      .bind(...pauses)
      .first();
    if (row !== null) return { outcome: "paused" };
  }
  if (w.stepUpReceiptId !== undefined) {
    const row = await db.prepare(`SELECT 1 AS ok FROM step_up_receipts WHERE ${RECEIPT_WHERE}`)
      .bind(...receiptParams)
      .first();
    if (row === null) return { outcome: "step_up_required" };
  }
  return { outcome: "conflict" };
}
