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

export type CustomInquiryErrorCode = "missing_description" | OrderIntentErrorCode;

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
