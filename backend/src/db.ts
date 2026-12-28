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
// that lands between authorization and write still stops the write. An owner
// credential also needs its operator to be active.

import { operationKeySchema } from "@hsk-ai-shop/shared";
import { OWNER_ACTIVE } from "./auth/credentials";
import { payloadHash } from "./auth/operator";
import { quarantinedSql } from "./recovery/gates";

const IDENTIFIER = /^[a-z][a-z0-9_]{0,62}$/;

export function ident(name: string): string {
  if (!IDENTIFIER.test(name)) throw new Error(`unsafe identifier: ${name}`);
  return name;
}

export type SqlValue = string | number | null;

export interface DependentInsert {
  table: string;
  values: Record<string, SqlValue>;
}

export interface DependentUpdate {
  table: string;
  set: Record<string, SqlValue>;
  where: readonly Condition[];
}

// Step 3.6. Extra column checks on the target row, evaluated in the same
// statement as the revision guard, e.g. a job lease generation and expiry.
export interface Condition {
  column: string;
  op: "=" | "<>" | "<" | "<=" | ">" | ">=" | "is_null" | "not_null";
  value?: SqlValue;
}

function conditionSql(conditions: readonly Condition[]): { sql: string; params: SqlValue[] } {
  let sql = "";
  const params: SqlValue[] = [];
  for (const c of conditions) {
    const column = ident(c.column);
    if (c.op === "is_null" || c.op === "not_null") {
      if (c.value !== undefined) throw new Error(`condition ${c.op} takes no value`);
      sql += ` AND ${column} IS ${c.op === "is_null" ? "" : "NOT "}NULL`;
      continue;
    }
    if (c.value === undefined || c.value === null) throw new Error(`condition on ${c.column} needs a value`);
    sql += ` AND ${column} ${c.op} ?`;
    params.push(c.value);
  }
  return { sql, params };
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
  // Step 3.6. Must also hold at commit, or the write loses as a conflict.
  conditions?: readonly Condition[];
  // Data-only related-row predicates coupled to this same guarded UPDATE.
  // Identifiers are validated server constants; every value is bound.
  requireExisting?: readonly { table: string; where: readonly Condition[] }[];
  requireAbsent?: readonly { table: string; where: readonly Condition[] }[];
  dependents?: DependentInsert[];
  dependentUpdates?: readonly DependentUpdate[];
  // Step 3.4. JSON result stored with the journal row and returned unchanged
  // to every retry of the same operation.
  result?: string;
}

export type GuardedResult =
  | { outcome: "applied"; revision: number; result?: string }
  | { outcome: "replayed"; revision: number; result?: string }
  | { outcome: "conflict" }
  | { outcome: "revoked" }
  | { outcome: "paused" }
  | { outcome: "step_up_required" }
  | { outcome: "key_reused" };

// The one set of rights an owner's Passkey approval may give an agent client:
// prepare catalog work, take the jobs that carry it and finish routine work
// (S06.07a, S15.02b). An older approval keeps the rights it named.
export const CATALOG_AGENT_SCOPES = '["catalog.prepare","jobs.run","routine.work"]';

export interface JournalRow {
  payload_hash: string;
  actor: string;
  action: string;
  resource_type: string;
  resource_id: string;
  expected_revision: number;
  result_revision: number;
  result: string | null;
}

const JOURNAL_SELECT =
  "SELECT payload_hash, actor, action, resource_type, resource_id, expected_revision, result_revision, result FROM operation_journal WHERE operation_key = ?";

// Step 3.4. A stored result travels with the replay; an operation without
// one returns only its revision, as before.
const withResult = (result: string | null) => (result === null ? {} : { result });

// Step 3.6. The journal row for an operation key, for callers that pick their
// target at run time (a job claim) and must answer a retry before picking.
export async function journalEntry(db: D1Database, key: string): Promise<JournalRow | null> {
  if (!operationKeySchema.safeParse(key).success) throw new Error("invalid operation key");
  return db.prepare(JOURNAL_SELECT).bind(key).first<JournalRow>();
}

async function priorResult(db: D1Database, w: GuardedWrite): Promise<GuardedResult | null> {
  const row = await db.prepare(JOURNAL_SELECT).bind(w.operation.key).first<JournalRow>();
  if (row === null) return null;
  // Step 3.4: the key is bound to actor, action, payload hash, resource and
  // expected revision. A repeat returns its prior result. Anything changed
  // under the same key conflicts and has no effect.
  const same =
    row.payload_hash === w.operation.payloadHash &&
    row.actor === w.operation.actor &&
    row.action === w.operation.action &&
    row.resource_type === w.table &&
    row.resource_id === w.id &&
    row.expected_revision === w.expectedRevision;
  return same
    ? { outcome: "replayed", revision: row.result_revision, ...withResult(row.result) }
    : { outcome: "key_reused" };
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

// Spends one passkey approval that the write itself does not carry
// (auth/owner-guard.ts). A spent approval passes again only for the operation
// it already completed, so a retry after a lost answer gets the first result.
export async function spendStepUpReceipt(
  db: D1Database,
  r: { receiptId: string; credentialId: string; action: string; payloadHash: string; operationKey: string },
): Promise<boolean> {
  const exact = [r.receiptId, r.credentialId, r.action, r.payloadHash] as const;
  const spent = await db
    .prepare(`UPDATE step_up_receipts SET consumed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE ${RECEIPT_WHERE}`)
    .bind(...exact)
    .run();
  if (spent.meta.changes === 1) return true;
  return (await db
    .prepare(`SELECT 1 FROM step_up_receipts WHERE id = ? AND session_credential_id = ? AND action = ? AND payload_hash = ?
      AND consumed_at IS NOT NULL AND EXISTS (SELECT 1 FROM operation_journal WHERE operation_key = ?)`)
    .bind(...exact, r.operationKey)
    .first()) !== null;
}

const CREATE_CREDENTIAL_UNQUARANTINED = ` AND NOT ${quarantinedSql("credential", "auth_credentials.id")}`;

async function credentialLive(db: D1Database, id: string, sensitiveCreate = false): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS ok FROM auth_credentials WHERE id = ? AND revoked_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now') AND ${OWNER_ACTIVE}${sensitiveCreate ? CREATE_CREDENTIAL_UNQUARANTINED : ""}`,
    )
    .bind(id)
    .first<{ ok: number }>();
  return row !== null;
}

// Step 3.3. Guard clauses shared by updates and creates: the caller's
// credential must still be live and no listed pause may be active at commit.
function guardClauses(credentialId: string | null, pauses: readonly string[]): { sql: string; params: SqlValue[] } {
  let sql = "";
  const params: SqlValue[] = [];
  if (credentialId !== null) {
    sql += ` AND EXISTS (SELECT 1 FROM auth_credentials WHERE id = ? AND revoked_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now') AND ${OWNER_ACTIVE})`;
    params.push(credentialId);
  }
  if (pauses.length > 0) {
    sql += ` AND NOT EXISTS (SELECT 1 FROM shop_pauses WHERE active = 1 AND id IN (${pauses.map(() => "?").join(", ")}))`;
    params.push(...pauses);
  }
  return { sql, params };
}

export async function pauseActive(db: D1Database, pauses: readonly string[]): Promise<boolean> {
  if (pauses.length === 0) return false;
  const row = await db
    .prepare(`SELECT 1 AS p FROM shop_pauses WHERE active = 1 AND id IN (${pauses.map(() => "?").join(", ")})`)
    .bind(...pauses)
    .first();
  return row !== null;
}

// Step 3.3. Guarded create. Same contract as guardedWrite for a new row:
// the row starts at revision 1, the journal records expected revision 0, and
// dependents commit only if the insert won. The id is generated by the
// server, so a replay is matched on key, actor, action, table and payload
// hash, and returns the id the first call created.
export interface GuardedCreate {
  table: string;
  id: string;
  operation: { key: string; actor: string; action: string; payloadHash: string };
  credentialId: string | null;
  pauseScopes?: readonly string[];
  values: Record<string, SqlValue>;
  dependents?: DependentInsert[];
  result?: string;
}

export type CreateResult =
  | { outcome: "applied"; id: string; result?: string }
  | { outcome: "replayed"; id: string; result?: string }
  | { outcome: "revoked" }
  | { outcome: "paused" }
  | { outcome: "key_reused" };

export async function priorCreate(
  db: D1Database,
  table: string,
  operation: GuardedCreate["operation"],
): Promise<CreateResult | null> {
  if (!operationKeySchema.safeParse(operation.key).success) throw new Error("invalid operation key");
  const row = await db.prepare(JOURNAL_SELECT).bind(operation.key).first<JournalRow>();
  if (row === null) return null;
  const same =
    row.payload_hash === operation.payloadHash &&
    row.actor === operation.actor &&
    row.action === operation.action &&
    row.resource_type === table &&
    row.expected_revision === 0;
  return same ? { outcome: "replayed", id: row.resource_id, ...withResult(row.result) } : { outcome: "key_reused" };
}

export type StepUpCreateResult = CreateResult | { outcome: "step_up_required" | "conflict" };
export type GuardedStepUpCreate = Omit<GuardedCreate, "credentialId" | "operation"> & {
  credentialId: string;
  operation: Omit<GuardedCreate["operation"], "payloadHash">;
  stepUpReceiptId: string;
  // The caller normalizes and validates this exact intent on the server.
  approval: { target: string; body: Readonly<Record<string, unknown>> };
};

// The challenge takes this body through existing payloadHash(action, target,
// body). Bind the validated key so identical content in two operations has
// distinct approvals, including during recovery of a previously saved result.
export function createStepUpBody(operationKey: string, body: Readonly<Record<string, unknown>>) {
  if (!operationKeySchema.safeParse(operationKey).success) throw new Error("invalid operation key");
  return { purpose: "guarded_create", operation_key: operationKey, body };
}

// Opt-in only. Keep ordinary creates unchanged.
export function guardedCreate(db: D1Database, w: GuardedCreate): Promise<CreateResult> {
  return create(db, w);
}

export async function guardedStepUpCreate(db: D1Database, w: GuardedStepUpCreate): Promise<StepUpCreateResult> {
  if (!w.credentialId || !w.stepUpReceiptId) return { outcome: "step_up_required" };
  const { approval, stepUpReceiptId, operation, ...write } = w;
  const hash = await payloadHash(operation.action, approval.target, createStepUpBody(operation.key, approval.body));
  return create(db, { ...write, operation: { ...operation, payloadHash: hash } }, stepUpReceiptId);
}

// This path starts in a Passkey-authenticated owner session. Use the same
// receipt binding as guardedWrite, with an added actor binding (the canonical
// actorLabel). A new agent connection is made only in the Shop's own session,
// never through the admin panel.
const createActor = (ownSessionOnly: boolean) => `EXISTS (SELECT 1 FROM auth_credentials
  WHERE auth_credentials.id = step_up_receipts.session_credential_id
    AND principal_kind = 'owner'${ownSessionOnly ? " AND via = 'direct'" : ""} AND 'owner:' || principal_ref = ?
    AND revoked_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    AND ${OWNER_ACTIVE}${CREATE_CREDENTIAL_UNQUARANTINED})`;
const createReceiptCheck = (ownSessionOnly: boolean) =>
  `SELECT 1 FROM step_up_receipts WHERE ${RECEIPT_WHERE} AND ${createActor(ownSessionOnly)}`;
const consumedCreateReceiptCheck = (ownSessionOnly: boolean) => `SELECT 1 FROM step_up_receipts
  WHERE id = ? AND session_credential_id = ? AND action = ? AND payload_hash = ?
    AND consumed_at IS NOT NULL AND ${createActor(ownSessionOnly)}`;

function create(db: D1Database, w: GuardedCreate): Promise<CreateResult>;
function create(db: D1Database, w: GuardedCreate, receiptId: string): Promise<StepUpCreateResult>;
async function create(db: D1Database, w: GuardedCreate, receiptId?: string): Promise<StepUpCreateResult> {
  const table = ident(w.table);
  const credentialGrant = table === "auth_credentials";
  // Both kinds of agent connection: a catalog credential and an OAuth grant.
  const ownSessionOnly = w.operation.action.startsWith("credential.");
  const receiptParams = receiptId === undefined
    ? []
    : [receiptId, w.credentialId, w.operation.action, w.operation.payloadHash, w.operation.actor];
  const readPrior = async (): Promise<StepUpCreateResult | null> => {
    const prior = await priorCreate(db, table, w.operation);
    if (prior?.outcome !== "replayed" || receiptId === undefined || w.credentialId === null) return prior;
    // The same live session can recover its response after the one-use
    // receipt is spent, even after the receipt's issuance window ends.
    if (!(await credentialLive(db, w.credentialId, true))) return { outcome: "revoked" };
    const bound = await db.prepare(consumedCreateReceiptCheck(ownSessionOnly)).bind(...receiptParams).first();
    return bound === null ? { outcome: "step_up_required" } : prior;
  };
  const prior = await readPrior();
  if (prior !== null) return prior;
  const entries = Object.entries(w.values);
  for (const [column] of entries) {
    if (["id", "revision", "last_operation_key"].includes(column)) {
      throw new Error(`column ${column} is managed by the guard`);
    }
  }
  // Auth credentials are immutable and do not have a revision column. Only
  // the owning session's exact, single-use Passkey approval may create one
  // through this path; its new random ID anchors the D1 batch and journal.
  if (credentialGrant && (receiptId === undefined || w.operation.action !== "credential.grant_catalog" ||
      w.values.principal_kind !== "agent" || w.values.scopes !== CATALOG_AGENT_SCOPES || w.values.via !== "direct" ||
      typeof w.values.token_digest !== "string" || !/^[a-f0-9]{64}$/.test(w.values.token_digest))) {
    throw new Error("unsupported credential grant");
  }
  const marker = credentialGrant ? [w.id] : [w.id, 1, w.operation.key];
  const cols = [...(credentialGrant ? ["id"] : ["id", "revision", "last_operation_key"]), ...entries.map(([c]) => ident(c))];
  const pauses = w.pauseScopes ?? [];
  const guard = guardClauses(w.credentialId, pauses);
  const receiptCheck = receiptId === undefined ? "" : ` AND EXISTS (${createReceiptCheck(ownSessionOnly)})`;
  // A digest cannot be reused, even after revocation or expiry.
  const unique = credentialGrant ? " AND NOT EXISTS (SELECT 1 FROM auth_credentials WHERE token_digest = ?)" : "";
  const uniqueParams = credentialGrant ? [w.values.token_digest as string] : [];
  const won = credentialGrant
    ? "EXISTS (SELECT 1 FROM auth_credentials WHERE id = ?)"
    : `EXISTS (SELECT 1 FROM ${table} WHERE id = ? AND revision = 1 AND last_operation_key = ?)`;
  const wonParams: SqlValue[] = credentialGrant ? [w.id] : [w.id, w.operation.key];
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO ${table} (${cols.join(", ")}) SELECT ${cols.map(() => "?").join(", ")}
         WHERE NOT EXISTS (SELECT 1 FROM ${table} WHERE id = ?)${unique}${guard.sql}${receiptCheck}`,
      )
      .bind(...marker, ...entries.map(([, v]) => v), w.id, ...uniqueParams, ...guard.params, ...receiptParams),
    db
      .prepare(
        `INSERT INTO operation_journal (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision, result)
         SELECT ?, ?, ?, ?, ?, ?, 0, 1, ? WHERE ${won}`,
      )
      .bind(w.operation.key, w.operation.actor, w.operation.action, w.operation.payloadHash, table, w.id, w.result ?? null, ...wonParams),
  ];
  if (receiptId !== undefined) {
    statements.push(
      db.prepare(`UPDATE step_up_receipts SET consumed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ? AND consumed_at IS NULL AND ${won}`).bind(receiptId, ...wonParams),
    );
  }
  for (const dep of w.dependents ?? []) {
    const depCols = Object.keys(dep.values).map(ident);
    if (depCols.length === 0) throw new Error("dependent insert needs at least one column");
    statements.push(
      db
        .prepare(`INSERT INTO ${ident(dep.table)} (${depCols.join(", ")}) SELECT ${depCols.map(() => "?").join(", ")} WHERE ${won}`)
        .bind(...Object.values(dep.values), ...wonParams),
    );
  }
  let results: D1Result[];
  try {
    results = await db.batch(statements);
  } catch (err) {
    if (!isJournalKeyConflict(err)) throw err;
    const raced = await readPrior();
    if (raced !== null) return raced;
    throw err;
  }
  // The guarded row changed, plus any rows its own triggers changed with it.
  if ((results[0]?.meta.changes ?? 0) >= 1) return { outcome: "applied", id: w.id, ...withResult(w.result ?? null) };
  const after = await readPrior();
  if (after !== null) return after;
  if (w.credentialId !== null && !(await credentialLive(db, w.credentialId, receiptId !== undefined))) {
    return { outcome: "revoked" };
  }
  if (await pauseActive(db, pauses)) return { outcome: "paused" };
  if (receiptId !== undefined &&
      (await db.prepare(createReceiptCheck(ownSessionOnly)).bind(...receiptParams).first()) === null) {
    return { outcome: "step_up_required" };
  }
  if (credentialGrant &&
      await db.prepare("SELECT 1 FROM auth_credentials WHERE token_digest = ?").bind(...uniqueParams).first()) {
    return { outcome: "conflict" };
  }
  throw new Error("guarded create lost without a known reason");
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
  const pauses = w.pauseScopes ?? [];
  const guard = guardClauses(w.credentialId, pauses);
  const extra = conditionSql(w.conditions ?? []);
  const related = [
    ...(w.requireExisting ?? []).map((check) => ({ ...check, absent: false })),
    ...(w.requireAbsent ?? []).map((check) => ({ ...check, absent: true })),
  ].map(({ table: target, where, absent }) => {
    const predicate = conditionSql(where);
    if (predicate.sql === "") throw new Error("related-row guard needs at least one condition");
    return { sql: ` AND ${absent ? "NOT " : ""}EXISTS (SELECT 1 FROM ${ident(target)} WHERE ${predicate.sql.slice(5)})`, params: predicate.params };
  });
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
        `UPDATE ${table} SET revision = ?, last_operation_key = ?${setSql} WHERE id = ? AND revision = ?${extra.sql}${related.map((r) => r.sql).join("")}${guard.sql}${receiptCheck}`,
      )
      .bind(
        next,
        w.operation.key,
        ...setEntries.map(([, v]) => v),
        w.id,
        w.expectedRevision,
        ...extra.params,
        ...related.flatMap((r) => r.params),
        ...guard.params,
        ...receiptParams,
      ),
    db
      .prepare(
        `INSERT INTO operation_journal (operation_key, actor, action, payload_hash, resource_type, resource_id, expected_revision, result_revision, result)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${won}`,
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
        w.result ?? null,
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
  for (const dep of w.dependentUpdates ?? []) {
    const depSet = Object.entries(dep.set);
    if (depSet.length === 0) throw new Error("dependent update needs at least one column");
    const depWhere = conditionSql(dep.where);
    if (depWhere.sql === "") throw new Error("dependent update needs at least one condition");
    const depSetSql = depSet.map(([c]) => `${ident(c)} = ?`).join(", ");
    statements.push(
      db
        .prepare(`UPDATE ${ident(dep.table)} SET ${depSetSql} WHERE ${depWhere.sql.slice(5)} AND ${won}`)
        .bind(...depSet.map(([, v]) => v), ...depWhere.params, ...wonParams),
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
  // The guarded row changed, plus any rows its own triggers changed with it.
  if ((results[0]?.meta.changes ?? 0) >= 1) return { outcome: "applied", revision: next, ...withResult(w.result ?? null) };
  // Lost the guard. If the same key won concurrently, return its result.
  const after = await priorResult(db, w);
  if (after !== null) return after;
  if (w.credentialId !== null && !(await credentialLive(db, w.credentialId))) {
    return { outcome: "revoked" };
  }
  if (await pauseActive(db, pauses)) return { outcome: "paused" };
  if (w.stepUpReceiptId !== undefined) {
    const row = await db.prepare(`SELECT 1 AS ok FROM step_up_receipts WHERE ${RECEIPT_WHERE}`)
      .bind(...receiptParams)
      .first();
    if (row === null) return { outcome: "step_up_required" };
  }
  return { outcome: "conflict" };
}
