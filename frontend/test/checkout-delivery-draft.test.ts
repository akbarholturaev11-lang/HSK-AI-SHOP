import { expect, it } from "vitest";
import type { CustomerLocalityDirectory } from "@hsk-ai-shop/shared";
import type { SavedCheckoutPreview } from "../src/inquiry/checkoutPreview";
import {
  draftLocality, draftRecipient, emptyDeliveryDraft, revalidateDraftLocality, revalidateDraftRecipient,
} from "../src/inquiry/checkoutDeliveryDraft";

const loc = { id: "loc_khujand", label_tj: "Хуҷанд", label_ru: "Худжанд", region_tj: "Суғд", region_ru: "Согдийская область" };
const address: SavedCheckoutPreview["addresses"][number] = {
  id: "adr_fixture", label: "Fixture contact", recipient_name: "  Fixture recipient  ",
  masked_phone: "+99290 **** 42", locality: { ...loc, available: true }, is_default: true,
};
const saved = (addresses: SavedCheckoutPreview["addresses"]): SavedCheckoutPreview => ({
  addresses, default_locality: loc, default_locality_unavailable: false, has_more: false,
});
const directory = (localities: CustomerLocalityDirectory["localities"], has_more = false): CustomerLocalityDirectory =>
  ({ localities, has_more });

it("retains only display fields in a presentation draft, never phone, street or route terms", () => {
  expect(draftLocality(loc)).toEqual({ id: "loc_khujand", label_tj: "Хуҷанд", label_ru: "Худжанд" });
  expect(draftRecipient(address)).toEqual({ id: "adr_fixture", name: "Fixture recipient" });
  expect(draftRecipient({ ...address, masked_phone: "***" })).toBeNull();
  expect(draftRecipient({ ...address, recipient_name: "  " })).toBeNull();
  expect(draftRecipient({ ...address, locality: { ...loc, available: false } })).toBeNull();
});

it("revalidates locality against current canonical directory, without switching to another city", () => {
  const draft = { ...emptyDeliveryDraft, locality: draftLocality(loc) };
  expect(revalidateDraftLocality(draft, directory([{ ...loc, label_tj: "Хуҷанди нав" }])).locality?.label_tj).toBe("Хуҷанди нав");
  expect(revalidateDraftLocality(draft, directory([], true)).locality).toBeNull();
  expect(draft.locality.id).toBe("loc_khujand");
});

it("drops deleted or ineligible recipients without silently saving a different contact", () => {
  const recipient = draftRecipient(address);
  const draft = { ...emptyDeliveryDraft, recipient };
  expect(revalidateDraftRecipient(draft, saved([{ ...address, id: "adr_another" }])).recipient).toBeNull();
  expect(revalidateDraftRecipient(draft, saved([{ ...address, locality: { ...loc, available: false } }])).recipient).toBeNull();
  expect(revalidateDraftRecipient(draft, saved([{ ...address, recipient_name: "Updated fixture" }])).recipient?.name).toBe("Updated fixture");
});
