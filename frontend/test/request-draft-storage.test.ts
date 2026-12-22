import { expect, it } from "vitest";
import { customDraftFingerprint, readRequestDraft, saveRequestDraft } from "../src/inquiry/request-draft-storage";

it("preserves the same intent across a tab reload but does not reuse it for changed terms or after clearing", () => {
  const storage = new Map<string, string>();
  const store = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
  } as Storage;
  const draft = { query: "Китоб", notes: "", quantity: 1, sourceUrl: "", updatedAt: 123 };
  const intent = { fingerprint: customDraftFingerprint(draft), key: "synthetic-intent-key-001" };
  saveRequestDraft(draft, intent, store);
  expect(readRequestDraft(store)).toEqual({ draft, intent, ownerKey: null });
  saveRequestDraft(draft, intent, store, "customer_fixture_a");
  expect(readRequestDraft(store)).toEqual({ draft, intent, ownerKey: "customer_fixture_a" });
  saveRequestDraft(draft, intent, store, "invalid owner scope");
  expect(readRequestDraft(store)).toBeNull(); // Invalid private scope never downgrades to a guest draft.
  const pending = { ...intent, confirmationPending: true } as const;
  saveRequestDraft(draft, pending, store, "customer_fixture_a");
  expect(readRequestDraft(store)).toEqual({ draft, intent: pending, ownerKey: "customer_fixture_a" });
  saveRequestDraft({ ...draft, quantity: 2 }, intent, store);
  expect(readRequestDraft(store)?.intent).toBeNull();
  saveRequestDraft({ ...draft, query: "" }, null, store);
  expect(readRequestDraft(store)).toBeNull();
});
