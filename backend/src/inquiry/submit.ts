// Step 9.2. Custom inquiry submission service (PLAN S03.02a, S04.01e).
//
// - Validates description, positive integer quantity (default 1), and optional
//   customer-owned photo attachments at submission time.
// - Rejects foreign or non-image evidence references before creating any intent.
// - Requires one verified notification channel (via submitOrderIntent) and
//   explicitly requires NO address, delivery phone, or payment at inquiry.
// - Routes to Requests (/orders?tab=requests) once per logical intent.
import {
  submitOrderIntent,
  type OrderIntentErrorCode,
  type OrderIntentRecord,
  type OrderItemRecord,
  type OrderOriginHost,
} from "../orders/intent";

export const REQUESTS_ROUTE = "/orders?tab=requests" as const;

export interface SubmitCustomInquiryInput {
  customerId: string;
  intentKey: string;
  originHost: OrderOriginHost;
  credentialId?: string;
  description: string;
  quantity?: number;
  sourceUrl?: string | null;
  preferences?: string | null;
  attachmentEvidenceIds?: string[];
  expectedNotificationRevision?: number;
}

export type CustomInquiryErrorCode =
  | "missing_description"
  | "foreign_attachment"
  | "unsupported_attachment_type"
  | OrderIntentErrorCode;

export type SubmitCustomInquiryResult =
  | {
      ok: true;
      outcome: "created" | "replayed";
      order: OrderIntentRecord;
      item: OrderItemRecord;
      nextRoute: typeof REQUESTS_ROUTE;
      errorCode: null;
    }
  | {
      ok: false;
      outcome: "rejected";
      order: null;
      item: null;
      nextRoute: null;
      errorCode: CustomInquiryErrorCode;
    };

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/**
 * Verifies every optional attachment exists in evidence_objects, is owned by
 * this customer, and is an allowed image type. Foreign or missing references
 * fail before any order intent is created.
 */
async function verifyCustomerPhotoAttachments(
  db: D1Database,
  customerId: string,
  attachmentIds: string[],
): Promise<{ ok: true } | { ok: false; errorCode: "foreign_attachment" | "unsupported_attachment_type" }> {
  if (attachmentIds.length === 0) return { ok: true };

  const uniqueIds = [...new Set(attachmentIds)];
  for (const id of uniqueIds) {
    const row = await db
      .prepare(
        `SELECT owner_kind, owner_ref, content_type
         FROM evidence_objects
         WHERE id = ?`,
      )
      .bind(id)
      .first<{ owner_kind: string; owner_ref: string; content_type: string }>();

    if (row === null || row.owner_kind !== "customer" || row.owner_ref !== customerId) {
      return { ok: false, errorCode: "foreign_attachment" };
    }
    if (!ALLOWED_IMAGE_TYPES.has(row.content_type)) {
      return { ok: false, errorCode: "unsupported_attachment_type" };
    }
  }

  return { ok: true };
}

export async function submitCustomInquiry(
  db: D1Database,
  input: SubmitCustomInquiryInput,
  now: Date = new Date(),
): Promise<SubmitCustomInquiryResult> {
  const description = input.description.trim();
  if (description.length === 0) {
    return {
      ok: false,
      outcome: "rejected",
      order: null,
      item: null,
      nextRoute: null,
      errorCode: "missing_description",
    };
  }

  const quantity = input.quantity ?? 1;
  const attachmentEvidenceIds = input.attachmentEvidenceIds ?? [];

  const attachmentCheck = await verifyCustomerPhotoAttachments(
    db,
    input.customerId,
    attachmentEvidenceIds,
  );
  if (!attachmentCheck.ok) {
    return {
      ok: false,
      outcome: "rejected",
      order: null,
      item: null,
      nextRoute: null,
      errorCode: attachmentCheck.errorCode,
    };
  }

  const result = await submitOrderIntent(
    db,
    {
      customerId: input.customerId,
      intentKey: input.intentKey,
      originHost: input.originHost,
      ...(input.credentialId === undefined ? {} : { credentialId: input.credentialId }),
      ...(input.expectedNotificationRevision !== undefined
        ? { expectedNotificationRevision: input.expectedNotificationRevision }
        : {}),
      items: [
        {
          kind: "custom_inquiry",
          description,
          quantity,
          ...(input.sourceUrl !== undefined ? { sourceUrl: input.sourceUrl } : {}),
          ...(input.preferences !== undefined ? { preferences: input.preferences } : {}),
          ...(attachmentEvidenceIds.length > 0 ? { attachmentEvidenceIds } : {}),
        },
      ],
    },
    now,
  );

  if (!result.ok) {
    return {
      ok: false,
      outcome: "rejected",
      order: null,
      item: null,
      nextRoute: null,
      errorCode: result.errorCode,
    };
  }

  return {
    ok: true,
    outcome: result.outcome,
    order: result.order,
    item: result.item,
    nextRoute: REQUESTS_ROUTE,
    errorCode: null,
  };
}
