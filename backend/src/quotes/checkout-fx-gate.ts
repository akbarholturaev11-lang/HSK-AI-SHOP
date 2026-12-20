import { quarantinedSql } from "../recovery/gates";

// Verified quote FX requires the exact recoverable document belonging to
// the recorder, not a pasted link, a browser exchange rate or a bare number.
export function recoverableFxGate(alias: "f" | "sf" | "ff"): string {
  return `EXISTS (SELECT 1 FROM evidence_objects fxp WHERE fxp.id = ${alias}.evidence_ref AND fxp.kind = 'supplier_document'
    AND fxp.owner_kind = 'owner' AND fxp.owner_ref = ${alias}.recorded_by AND NOT ${quarantinedSql("evidence", "fxp.id")})`;
}
