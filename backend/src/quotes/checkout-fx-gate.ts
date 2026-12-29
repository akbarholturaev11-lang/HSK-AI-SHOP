import { bankRateGate } from "../pricing/bank-rates";
import { quarantinedSql } from "../recovery/gates";

// Verified quote FX is either what a bank showed the Shop itself, kept with its
// answer, or the exact recoverable document of the owner who wrote it. Never a
// pasted link, a browser exchange rate or a bare number.
export function recoverableFxGate(alias: "f" | "sf" | "ff"): string {
  return `(${bankRateGate(alias)} OR EXISTS (SELECT 1 FROM evidence_objects fxp WHERE fxp.id = ${alias}.evidence_ref AND fxp.kind = 'supplier_document'
    AND fxp.owner_kind = 'owner' AND fxp.owner_ref = ${alias}.recorded_by AND NOT ${quarantinedSql("evidence", "fxp.id")}))`;
}
