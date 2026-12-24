// Step 3.8. Protected fixture export, isolated restore and reconciliation
// before workers reopen (PLAN S13.04a, S15.04a; data-api-recovery spec
// "Restore and external effects").
//
// Export
//   exportFixture writes every durable Shop table, in foreign-key order, into
//   one versioned JSON fixture. Single-use and short-lived material
//   (sign-in challenges, evidence tickets, step-up receipts) is left out, so a
//   restored copy can never replay it. The manifest carries per-table row
//   counts and SHA-256 digests, the evidence references (object key, size,
//   hash), the outstanding operations (live jobs, unsettled deliveries, jobs
//   and deliveries with an external effect in flight) and the credentials
//   already revoked. The fixture hash covers the manifest, and the manifest
//   covers every table digest, so any edited row is caught. No ledger table
//   exists yet; balances join the manifest with the money steps.
//
// Restore
//   restoreFixture loads a verified fixture only into an isolated copy: the
//   target must be on the same migrations and hold no Shop rows. It then
//   opens a LOCKED recovery run and quarantines every affected item:
//     - evidence whose private object is missing or no longer matches;
//     - credentials revoked after the backup point (kept revoked), and the
//       jobs those principals still held;
//     - every live credential when no current revocation evidence is given;
//     - jobs and deliveries whose external effect was in flight.
//   While the run is LOCKED no worker claims new work. The owner unlocks only
//   after every unknown effect has been reconciled from real evidence; other
//   quarantined items stay out of use until each is resolved.
//
// Orphans
//   reconcileOrphans lists private objects no evidence row references. It
//   deletes one only when it is older than the grace period, no restore is
//   LOCKED, and it was written before the latest restore's backup point;
//   anything newer may be real evidence lost by the restore and is kept.
import { payloadHash } from "../auth/operator";
import { actorLabel, type Principal } from "../auth/policy";
import { ident, type SqlValue } from "../db";
import { runUpdate } from "../operations";
import { WORKERS_LOCKED_SQL, type RefType } from "./gates";

export { quarantinedSql, WORKERS_LOCKED_SQL } from "./gates";

export const FIXTURE_FORMAT = "hsk-ai-shop/fixture" as const;
export const FIXTURE_VERSION = 1 as const;

// Foreign-key order: a table comes after every table it references.
export const FIXTURE_TABLES = [
  "operators",
  "operator_passkeys",
  "operator_enrollment_grants",
  "auth_credentials",
  "shop_pauses",
  "operation_journal",
  "evidence_objects",
  "audit_events",
  "outbox_events",
  "dispatch_deliveries",
  "agent_jobs",
  "job_outputs",
  // Step 4.1. product_categories is left out: the product_category_sets
  // trigger rebuilds it as the history rows load in revision order.
  "categories",
  "products",
  "product_category_sets",
  "skus",
  "offers",
  // Step 4.2.
  "supplier_sources",
  "catalog_revisions",
  // Step 4.3.
  "bundle_components",
  // Step 4.5. Used assertion ids, so a restore cannot reopen a replay.
  "bridge_assertions",
  // Step 5.2. SKU media provenance, rights and approved square WebP derivatives.
  "sku_media",
  // PLAN S12.04g. Product videos; the file itself stays in R2.
  "product_videos",
] as const;
export type FixtureTable = (typeof FIXTURE_TABLES)[number];

// Deterministic row order for digests.
const ORDER_BY: Record<FixtureTable, string> = {
  operators: "id",
  operator_passkeys: "id",
  operator_enrollment_grants: "id",
  auth_credentials: "id",
  shop_pauses: "id",
  operation_journal: "operation_key",
  evidence_objects: "id",
  audit_events: "id",
  outbox_events: "id",
  dispatch_deliveries: "id",
  agent_jobs: "id",
  job_outputs: "job_id, name, seq",
  categories: "id",
  products: "id",
  product_category_sets: "product_id, product_revision",
  skus: "id",
  offers: "id",
  supplier_sources: "id",
  catalog_revisions: "entity_type, entity_id, material_revision",
  bundle_components: "bundle_sku_id, composition_version, component_sku_id",
  bridge_assertions: "jti",
  sku_media: "id",
  product_videos: "id",
};

export const RECOVERY_DEFAULTS = {
  orphanGraceSeconds: 24 * 3600,
  insertChunk: 40,
} as const;

type Row = Record<string, SqlValue>;

export interface FixtureManifest {
  counts: Record<FixtureTable, number>;
  digests: Record<FixtureTable, string>;
  references: { evidence: { id: string; object_key: string; byte_size: number; sha256: string }[] };
  outstanding: {
    jobs: { id: string; state: string; effect: string }[];
    deliveries: { id: string; state: string }[];
  };
  revoked_credentials: string[];
}

export interface Fixture {
  format: typeof FIXTURE_FORMAT;
  version: typeof FIXTURE_VERSION;
  exported_at: string;
  migrations: string[];
  manifest: FixtureManifest;
  tables: Record<FixtureTable, Row[]>;
  sha256: string;
}

const iso = (d: Date) => d.toISOString();

async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// JSON with object keys sorted, so the same rows always hash the same.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

const random = () => {
  let s = "";
  for (const b of crypto.getRandomValues(new Uint8Array(16))) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function appliedMigrations(db: D1Database): Promise<string[]> {
  const rows = await db.prepare("SELECT name FROM d1_migrations ORDER BY name").all<{ name: string }>();
  return rows.results.map((r) => r.name);
}

async function fixtureHash(f: Omit<Fixture, "tables" | "sha256">): Promise<string> {
  return sha256Hex(canonical({ format: f.format, version: f.version, exported_at: f.exported_at, migrations: f.migrations, manifest: f.manifest }));
}

// ------------------------------------------------------------------ export

export async function exportFixture(db: D1Database, now: Date = new Date()): Promise<Fixture> {
  const tables = {} as Record<FixtureTable, Row[]>;
  const counts = {} as Record<FixtureTable, number>;
  const digests = {} as Record<FixtureTable, string>;
  for (const table of FIXTURE_TABLES) {
    const rows = (await db.prepare(`SELECT * FROM ${ident(table)} ORDER BY ${ORDER_BY[table]}`).all<Row>()).results;
    tables[table] = rows;
    counts[table] = rows.length;
    digests[table] = await sha256Hex(canonical(rows));
  }
  const evidence = tables.evidence_objects.map((r) => ({
    id: String(r.id),
    object_key: String(r.object_key),
    byte_size: Number(r.byte_size),
    sha256: String(r.sha256),
  }));
  const jobs = tables.agent_jobs
    .filter((r) => ["QUEUED", "RUNNING", "RETRY_WAIT", "BLOCKED"].includes(String(r.state)) || ["PENDING", "UNKNOWN"].includes(String(r.external_effect_state)))
    .map((r) => ({ id: String(r.id), state: String(r.state), effect: String(r.external_effect_state) }));
  const deliveries = tables.dispatch_deliveries
    .filter((r) => ["PENDING", "SENDING", "UNKNOWN"].includes(String(r.state)))
    .map((r) => ({ id: String(r.id), state: String(r.state) }));
  const revoked = tables.auth_credentials.filter((r) => r.revoked_at !== null).map((r) => String(r.id));
  const head = {
    format: FIXTURE_FORMAT,
    version: FIXTURE_VERSION,
    exported_at: iso(now),
    migrations: await appliedMigrations(db),
    manifest: { counts, digests, references: { evidence }, outstanding: { jobs, deliveries }, revoked_credentials: revoked },
  };
  return { ...head, tables, sha256: await fixtureHash(head) };
}

// ------------------------------------------------------------------ verify

export type FixtureProblem = "malformed" | "unsupported_version" | "hash_mismatch" | "count_mismatch" | "digest_mismatch";

export async function verifyFixture(value: unknown): Promise<{ ok: true; fixture: Fixture } | { ok: false; problem: FixtureProblem; table?: string }> {
  if (typeof value !== "object" || value === null) return { ok: false, problem: "malformed" };
  const f = value as Partial<Fixture>;
  if (f.format !== FIXTURE_FORMAT) return { ok: false, problem: "malformed" };
  if (f.version !== FIXTURE_VERSION) return { ok: false, problem: "unsupported_version" };
  if (
    typeof f.exported_at !== "string" ||
    !Array.isArray(f.migrations) ||
    typeof f.manifest !== "object" ||
    f.manifest === null ||
    typeof f.tables !== "object" ||
    f.tables === null ||
    typeof f.sha256 !== "string"
  ) {
    return { ok: false, problem: "malformed" };
  }
  const fixture = f as Fixture;
  if ((await fixtureHash(fixture)) !== fixture.sha256) return { ok: false, problem: "hash_mismatch" };
  for (const table of FIXTURE_TABLES) {
    const rows = fixture.tables[table];
    if (!Array.isArray(rows)) return { ok: false, problem: "malformed", table };
    if (rows.length !== fixture.manifest.counts[table]) return { ok: false, problem: "count_mismatch", table };
    if ((await sha256Hex(canonical(rows))) !== fixture.manifest.digests[table]) return { ok: false, problem: "digest_mismatch", table };
  }
  return { ok: true, fixture };
}

// ------------------------------------------------------------------ restore

export interface RevocationEvidence {
  // Credentials revoked according to current authoritative records, with
  // when. Applied to the copy; the restore never revives one of them.
  revoked: readonly { credentialId: string; revokedAt: string }[];
}

export interface RestoreInput {
  fixture: unknown;
  media: R2Bucket;
  restoredBy: string;
  // null: no current revocation evidence, so every live credential in the
  // copy is quarantined until the owner confirms it.
  revocations: RevocationEvidence | null;
  now?: Date;
}

export type QuarantineKind = "missing_media" | "media_mismatch" | "revoked_after_backup" | "credential_unverified" | "unknown_effect";

export interface RestoreReport {
  runId: string;
  counts: Record<FixtureTable, number>;
  quarantined: Record<QuarantineKind, number>;
}

export type RestoreResult =
  | { outcome: "restored"; report: RestoreReport }
  | { outcome: "invalid_fixture"; problem: FixtureProblem; table?: string }
  | { outcome: "schema_mismatch" }
  | { outcome: "not_isolated" };

async function isolated(db: D1Database): Promise<boolean> {
  for (const table of FIXTURE_TABLES) {
    const sql =
      table === "shop_pauses"
        ? "SELECT COUNT(*) AS n FROM shop_pauses WHERE active <> 0 OR revision <> 1 OR changed_by IS NOT NULL"
        : table === "categories"
          ? "SELECT COUNT(*) AS n FROM categories WHERE revision <> 1 OR last_operation_key <> 'seed:0009_catalog'"
          : `SELECT COUNT(*) AS n FROM ${ident(table)}`;
    if (((await db.prepare(sql).first<{ n: number }>())?.n ?? 1) !== 0) return false;
  }
  const runs = await db.prepare("SELECT COUNT(*) AS n FROM recovery_runs").first<{ n: number }>();
  return (runs?.n ?? 1) === 0;
}

async function columnsOf(db: D1Database, table: string): Promise<Set<string>> {
  const rows = await db.prepare(`PRAGMA table_info(${ident(table)})`).all<{ name: string }>();
  return new Set(rows.results.map((r) => r.name));
}

async function loadRows(db: D1Database, table: FixtureTable, rows: readonly Row[]): Promise<void> {
  if (rows.length === 0) return;
  const known = await columnsOf(db, table);
  // shop_pauses and categories rows are seeded by migrations: the fixture's state replaces them.
  const verb = table === "shop_pauses" || table === "categories" ? "INSERT OR REPLACE" : "INSERT";
  const statements = rows.map((row) => {
    const cols = Object.keys(row);
    for (const c of cols) if (!known.has(c)) throw new Error(`fixture column ${table}.${c} is not in the schema`);
    return db
      .prepare(`${verb} INTO ${ident(table)} (${cols.map(ident).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`)
      .bind(...cols.map((c) => row[c] ?? null));
  });
  for (let i = 0; i < statements.length; i += RECOVERY_DEFAULTS.insertChunk) {
    await db.batch(statements.slice(i, i + RECOVERY_DEFAULTS.insertChunk));
  }
}

async function mediaProblem(media: R2Bucket, ref: { object_key: string; byte_size: number; sha256: string }): Promise<QuarantineKind | null> {
  const object = await media.get(ref.object_key);
  if (object === null) return "missing_media";
  const bytes = new Uint8Array(await object.arrayBuffer());
  if (bytes.length !== ref.byte_size || (await sha256Hex(bytes)) !== ref.sha256) return "media_mismatch";
  return null;
}

export async function restoreFixture(db: D1Database, input: RestoreInput): Promise<RestoreResult> {
  const now = input.now ?? new Date();
  const checked = await verifyFixture(input.fixture);
  if (!checked.ok) {
    return checked.table === undefined
      ? { outcome: "invalid_fixture", problem: checked.problem }
      : { outcome: "invalid_fixture", problem: checked.problem, table: checked.table };
  }
  const fixture = checked.fixture;
  if (canonical(await appliedMigrations(db)) !== canonical(fixture.migrations)) return { outcome: "schema_mismatch" };
  if (!(await isolated(db))) return { outcome: "not_isolated" };

  // Lock first, so no worker starts on partly loaded data.
  const runId = `rcv_${random()}`;
  await db
    .prepare(
      "INSERT INTO recovery_runs (id, fixture_sha256, fixture_version, backup_at, restored_at, restored_by, state) VALUES (?, ?, ?, ?, ?, ?, 'LOCKED')",
    )
    .bind(runId, fixture.sha256, fixture.version, fixture.exported_at, iso(now), input.restoredBy)
    .run();
  for (const table of FIXTURE_TABLES) await loadRows(db, table, fixture.tables[table]);

  const quarantined: Record<QuarantineKind, number> = {
    missing_media: 0,
    media_mismatch: 0,
    revoked_after_backup: 0,
    credential_unverified: 0,
    unknown_effect: 0,
  };
  const marks: D1PreparedStatement[] = [];
  const mark = (kind: QuarantineKind, refType: RefType, refId: string) => {
    quarantined[kind] += 1;
    marks.push(
      db
        .prepare(
          "INSERT OR IGNORE INTO recovery_quarantine (id, run_id, kind, ref_type, ref_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(`rq_${random()}`, runId, kind, refType, refId, iso(now)),
    );
  };

  for (const ref of fixture.manifest.references.evidence) {
    const problem = await mediaProblem(input.media, ref);
    if (problem !== null) mark(problem, "evidence", ref.id);
  }

  const credentials = fixture.tables.auth_credentials;
  if (input.revocations === null) {
    for (const c of credentials) {
      if (c.revoked_at === null && String(c.expires_at) > iso(now)) mark("credential_unverified", "credential", String(c.id));
    }
  } else {
    for (const r of input.revocations.revoked) {
      const c = credentials.find((row) => row.id === r.credentialId);
      if (c === undefined || c.revoked_at !== null) continue;
      marks.push(db.prepare("UPDATE auth_credentials SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").bind(r.revokedAt, r.credentialId));
      mark("revoked_after_backup", "credential", r.credentialId);
      // Work the revoked principal still held in the copy stays out of use.
      for (const j of fixture.tables.agent_jobs) {
        if (j.state === "RUNNING" && j.lease_owner_kind === c.principal_kind && j.lease_owner_ref === c.principal_ref) {
          mark("revoked_after_backup", "job", String(j.id));
        }
      }
    }
  }

  for (const j of fixture.tables.agent_jobs) {
    if (j.external_effect_state === "PENDING" || j.external_effect_state === "UNKNOWN") mark("unknown_effect", "job", String(j.id));
  }
  for (const d of fixture.tables.dispatch_deliveries) {
    if (d.state === "SENDING" || d.state === "UNKNOWN") mark("unknown_effect", "delivery", String(d.id));
  }
  for (let i = 0; i < marks.length; i += RECOVERY_DEFAULTS.insertChunk) {
    await db.batch(marks.slice(i, i + RECOVERY_DEFAULTS.insertChunk));
  }
  return { outcome: "restored", report: { runId, counts: fixture.manifest.counts, quarantined } };
}

// ------------------------------------------------------------------ gates used by workers and readers

export async function workersLocked(db: D1Database): Promise<boolean> {
  return (await db.prepare(`SELECT ${WORKERS_LOCKED_SQL} AS locked`).first<{ locked: number }>())?.locked === 1;
}

// ------------------------------------------------------------------ owner reconciliation

export interface QuarantineRow {
  id: string;
  run_id: string;
  kind: QuarantineKind;
  ref_type: RefType;
  ref_id: string;
  state: "OPEN" | "RESOLVED";
  revision: number;
}

export type Resolution = "effect_reconciled" | "media_recovered" | "kept_revoked" | "work_released" | "confirmed_live" | "revoked";

export type ReconcileResult =
  | { outcome: "applied" | "replayed"; revision: number }
  | { outcome: "forbidden" | "not_found" | "invalid_request" | "unresolved" | "conflict" | "revoked" | "key_reused" };

// Which resolutions fit which quarantine, and what must be true first.
const ALLOWED: Record<QuarantineKind, readonly Resolution[]> = {
  missing_media: ["media_recovered"],
  media_mismatch: ["media_recovered"],
  revoked_after_backup: ["kept_revoked", "work_released"],
  credential_unverified: ["confirmed_live", "revoked"],
  unknown_effect: ["effect_reconciled"],
};

async function stillUnresolved(db: D1Database, media: R2Bucket, q: QuarantineRow, resolution: Resolution): Promise<boolean> {
  switch (q.ref_type) {
    case "job": {
      const j = await db
        .prepare("SELECT state, external_effect_state, lease_owner_kind, lease_owner_ref FROM agent_jobs WHERE id = ?")
        .bind(q.ref_id)
        .first<{ state: string; external_effect_state: string; lease_owner_kind: string | null; lease_owner_ref: string | null }>();
      if (j === null) return true;
      if (q.kind === "unknown_effect") return j.external_effect_state === "PENDING" || j.external_effect_state === "UNKNOWN";
      // revoked_after_backup on a job: released once no revoked principal holds it.
      if (resolution !== "work_released" || j.state !== "RUNNING") return resolution !== "work_released";
      const live = await db
        .prepare(
          "SELECT COUNT(*) AS n FROM auth_credentials WHERE principal_kind = ? AND principal_ref = ? AND revoked_at IS NULL",
        )
        .bind(j.lease_owner_kind, j.lease_owner_ref)
        .first<{ n: number }>();
      return j.lease_owner_kind !== "owner" && (live?.n ?? 0) === 0;
    }
    case "delivery": {
      const d = await db.prepare("SELECT state FROM dispatch_deliveries WHERE id = ?").bind(q.ref_id).first<{ state: string }>();
      return d === null || d.state === "SENDING" || d.state === "UNKNOWN";
    }
    case "evidence": {
      const e = await db
        .prepare("SELECT object_key, byte_size, sha256 FROM evidence_objects WHERE id = ?")
        .bind(q.ref_id)
        .first<{ object_key: string; byte_size: number; sha256: string }>();
      return e === null || (await mediaProblem(media, e)) !== null;
    }
    case "credential": {
      const c = await db.prepare("SELECT revoked_at FROM auth_credentials WHERE id = ?").bind(q.ref_id).first<{ revoked_at: string | null }>();
      if (c === null) return true;
      if (resolution === "kept_revoked") return c.revoked_at === null;
      if (resolution === "work_released") return true;
      return false;
    }
  }
}

export async function resolveQuarantine(
  db: D1Database,
  media: R2Bucket,
  principal: Principal,
  input: { key: string; id: string; expectedRevision: number; resolution: Resolution; now?: Date },
): Promise<ReconcileResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  const now = input.now ?? new Date();
  const actor = actorLabel(principal);
  const hash = await payloadHash("recovery.resolve", input.id, { resolution: input.resolution, expected_revision: input.expectedRevision });
  const q = await db.prepare("SELECT * FROM recovery_quarantine WHERE id = ?").bind(input.id).first<QuarantineRow>();
  if (q === null) return { outcome: "not_found" };
  const write = {
    table: "recovery_quarantine",
    id: q.id,
    expectedRevision: input.expectedRevision,
    operation: { key: input.key, actor, action: "recovery.resolve", payloadHash: hash },
    credentialId: principal.credentialId,
    resourceType: "recovery",
    audit: { kind: q.kind, resolution: input.resolution },
    conditions: [{ column: "state", op: "=" as const, value: "OPEN" }],
    set: { state: "RESOLVED", resolution: input.resolution, resolved_by: actor, resolved_at: iso(now) },
    // Revoke in the same atomic batch as lifting the quarantine so a revoked
    // caller or stale revision never mutates auth_credentials, and the
    // credential is never usable between the two changes.
    ...(input.resolution === "revoked"
      ? {
          updates: [
            {
              table: "auth_credentials",
              set: { revoked_at: iso(now) },
              where: [
                { column: "id", op: "=" as const, value: q.ref_id },
                { column: "revoked_at", op: "is_null" as const },
              ],
            },
          ],
        }
      : {}),
  };
  if (q.state === "OPEN") {
    if (!ALLOWED[q.kind].includes(input.resolution)) return { outcome: "invalid_request" };
    if (await stillUnresolved(db, media, q, input.resolution)) return { outcome: "unresolved" };
  }
  const result = await runUpdate(db, write);
  return result.outcome === "applied" || result.outcome === "replayed"
    ? { outcome: result.outcome, revision: result.revision }
    : { outcome: result.outcome === "key_reused" || result.outcome === "revoked" ? result.outcome : "conflict" };
}

export type UnlockResult =
  | { outcome: "applied" | "replayed"; revision: number }
  | { outcome: "forbidden" | "not_found" | "unresolved" | "conflict" | "revoked" | "key_reused" };

// Opens workers again after a restore. Refused while any unknown external
// effect of the run is still open. Other quarantined items stay out of use.
export async function unlockWorkers(
  db: D1Database,
  principal: Principal,
  input: { key: string; runId: string; expectedRevision: number; now?: Date },
): Promise<UnlockResult> {
  if (principal.kind !== "owner") return { outcome: "forbidden" };
  const now = input.now ?? new Date();
  const actor = actorLabel(principal);
  const hash = await payloadHash("recovery.unlock", input.runId, { expected_revision: input.expectedRevision });
  const run = await db.prepare("SELECT id, state FROM recovery_runs WHERE id = ?").bind(input.runId).first<{ id: string; state: string }>();
  if (run === null) return { outcome: "not_found" };
  const open = `NOT EXISTS (SELECT 1 FROM recovery_quarantine WHERE run_id = ? AND kind = 'unknown_effect' AND state = 'OPEN')`;
  if (run.state === "LOCKED") {
    const pending = await db.prepare(`SELECT ${open} AS clear`).bind(run.id).first<{ clear: number }>();
    if (pending?.clear !== 1) return { outcome: "unresolved" };
  }
  const result = await runUpdate(db, {
    table: "recovery_runs",
    id: run.id,
    expectedRevision: input.expectedRevision,
    operation: { key: input.key, actor, action: "recovery.unlock", payloadHash: hash },
    credentialId: principal.credentialId,
    resourceType: "recovery",
    audit: {},
    conditions: [{ column: "state", op: "=", value: "LOCKED" }],
    set: { state: "UNLOCKED", unlocked_by: actor, unlocked_at: iso(now) },
  });
  return result.outcome === "applied" || result.outcome === "replayed"
    ? { outcome: result.outcome, revision: result.revision }
    : { outcome: result.outcome === "key_reused" || result.outcome === "revoked" ? result.outcome : "conflict" };
}

// ------------------------------------------------------------------ orphan objects

export interface OrphanReport {
  deleted: string[];
  kept: { key: string; reason: "too_new" | "after_backup" | "restore_locked" }[];
}

export async function reconcileOrphans(
  db: D1Database,
  media: R2Bucket,
  opts: { now?: Date; graceSeconds?: number; prefix?: string; dryRun?: boolean } = {},
): Promise<OrphanReport> {
  const now = opts.now ?? new Date();
  const grace = (opts.graceSeconds ?? RECOVERY_DEFAULTS.orphanGraceSeconds) * 1000;
  const locked = await workersLocked(db);
  const lastBackup = await db
    .prepare("SELECT backup_at FROM recovery_runs ORDER BY restored_at DESC LIMIT 1")
    .first<{ backup_at: string }>();
  const report: OrphanReport = { deleted: [], kept: [] };
  let cursor: string | undefined;
  do {
    const page = await media.list({ ...(opts.prefix === undefined ? {} : { prefix: opts.prefix }), ...(cursor === undefined ? {} : { cursor }) });
    for (const object of page.objects) {
      const referenced = await db
        .prepare(
          "SELECT 1 AS x FROM evidence_objects WHERE object_key = ? UNION ALL SELECT 1 AS x FROM sku_media WHERE webp_object_key = ? UNION ALL SELECT 1 AS x FROM product_videos WHERE object_key = ? LIMIT 1",
        )
        .bind(object.key, object.key, object.key)
        .first();
      if (referenced !== null) continue;
      if (locked) report.kept.push({ key: object.key, reason: "restore_locked" });
      else if (now.getTime() - object.uploaded.getTime() < grace) report.kept.push({ key: object.key, reason: "too_new" });
      else if (lastBackup !== null && iso(object.uploaded) >= lastBackup.backup_at) report.kept.push({ key: object.key, reason: "after_backup" });
      else {
        if (opts.dryRun !== true) await media.delete(object.key);
        report.deleted.push(object.key);
      }
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor !== undefined);
  return report;
}
