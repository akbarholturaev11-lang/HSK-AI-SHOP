// One guard for the owner's two doors (panel plan, task 3.1; owner decision
// 2026-12-28): the Shop's own passkey session and the single admin panel
// ("bridge"). The panel asks for a passkey when it opens, so both doors are the
// same person and routine work (drafts, texts, photos, tracking) is open to
// both.
//
// Through the panel, what publishes or removes, touches money, a limit or a
// receiving account also needs a fresh passkey for exactly this content:
// - an action whose POLICY rule has `stepUp` spends its receipt inside its own
//   guarded write, whichever door it came through;
// - an action in PANEL_APPROVED has no such receipt of its own, so its route
//   asks panelApproval() before the write.
//
// Agent connections (owner-agent-access.ts, mcp-oauth.ts) stay in the Shop's
// own settings and do not use this file.
import { operationKeySchema, OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import type { AppContext } from "../http";
import { spendStepUpReceipt } from "../db";
import { quarantinedSql } from "../recovery/gates";
import { payloadHash } from "./operator";
import type { Principal } from "./policy";

export const STEP_UP_HEADER = "X-Step-Up-Receipt";

export function isOwner(p: Principal): boolean {
  return p.kind === "owner" && Boolean(p.credentialId);
}

// Re-checked inside a write or read: the credential is still live and its
// operator is active. Binds credential id, then operator id.
export const LIVE_OWNER_SQL = `EXISTS (SELECT 1 FROM auth_credentials own JOIN operators opr ON opr.id = own.principal_ref
  WHERE own.id = ? AND own.principal_ref = ? AND own.principal_kind = 'owner' AND opr.status = 'active'
    AND own.revoked_at IS NULL AND julianday(own.expires_at) > julianday('now') AND NOT ${quarantinedSql("credential", "own.id")})`;

export const PANEL_APPROVED = [
  "offer.publish_website",
  "offer.set_status",
  "order.issue_reviewed_quote",
  "payment.reject_receipt",
  "receiving.deactivate_method",
  "refunds.destination_review",
  "marketing.publish",
  "laklak.commission_profile",
  "rewards.campaign_activate",
] as const;
export type PanelApproved = (typeof PANEL_APPROVED)[number];

// The passkey is bound to the operation key too. A repeated request after a
// lost answer finds its first result; the same approval never does a second
// thing.
export const panelApprovalBody = (operationKey: string, body: unknown) =>
  ({ purpose: "panel_approval", operation_key: operationKey, body });

// True when the request may go on. The Shop's own session keeps its rules.
export async function panelApproval(c: AppContext, action: PanelApproved, target: string, body: unknown): Promise<boolean> {
  const p = c.get("principal");
  if (p.via !== "bridge") return true;
  const receiptId = c.req.header(STEP_UP_HEADER);
  const key = operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));
  if (!receiptId || !key.success) return false;
  return spendStepUpReceipt(c.env.SHOP_DB, {
    receiptId, credentialId: p.credentialId, action, operationKey: key.data,
    payloadHash: await payloadHash(action, target, panelApprovalBody(key.data, body)),
  });
}
