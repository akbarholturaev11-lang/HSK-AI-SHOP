import type { CustomerLocalityDirectory } from "@hsk-ai-shop/shared";
import type { SavedCheckoutPreview } from "./checkoutPreview";

type Locality = CustomerLocalityDirectory["localities"][number];
type Recipient = SavedCheckoutPreview["addresses"][number];
export type CheckoutDraftLocality = Pick<Locality, "id" | "label_tj" | "label_ru">;
export type CheckoutDraftRecipient = { id: string; name: string };
export type CheckoutDeliveryDraft = { locality: CheckoutDraftLocality | null; recipient: CheckoutDraftRecipient | null };
export const emptyDeliveryDraft: CheckoutDeliveryDraft = { locality: null, recipient: null };

export function draftLocality(row: Locality): CheckoutDraftLocality {
  return { id: row.id, label_tj: row.label_tj, label_ru: row.label_ru };
}

export function draftRecipient(row: Recipient): CheckoutDraftRecipient | null {
  const name = row.recipient_name.trim();
  return row.locality.available && name && row.masked_phone && row.masked_phone !== "***"
    ? { id: row.id, name }
    : null;
}

export function revalidateDraftLocality(draft: CheckoutDeliveryDraft, directory: CustomerLocalityDirectory): CheckoutDeliveryDraft {
  if (draft.locality === null) return draft;
  const active = directory.localities.find((row) => row.id === draft.locality?.id);
  // An omitted row is not a verified choice even when the response is bounded.
  return { ...draft, locality: active ? draftLocality(active) : null };
}

export function revalidateDraftRecipient(draft: CheckoutDeliveryDraft, saved: SavedCheckoutPreview): CheckoutDeliveryDraft {
  if (draft.recipient === null) return draft;
  const owned = saved.addresses.find((row) => row.id === draft.recipient?.id);
  return { ...draft, recipient: owned ? draftRecipient(owned) : null };
}
