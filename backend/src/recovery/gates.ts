// Step 3.8. SQL gates that keep restored work out of use. No imports, so the
// credential, job, evidence and dispatch modules can use them without a cycle.
export type RefType = "evidence" | "credential" | "job" | "delivery";

// True while a restore keeps workers locked.
export const WORKERS_LOCKED_SQL = "EXISTS (SELECT 1 FROM recovery_runs WHERE state = 'LOCKED')";

// True when the row named by refColumn has an open quarantine. refType and
// refColumn are fixed strings from server code, never request input.
export function quarantinedSql(refType: RefType, refColumn: string): string {
  return `EXISTS (SELECT 1 FROM recovery_quarantine q WHERE q.state = 'OPEN' AND q.ref_type = '${refType}' AND q.ref_id = CAST(${refColumn} AS TEXT))`;
}
