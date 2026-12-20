import { expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { CustomerCheckout } from "../src/inquiry/CustomerCustomCheckout";
import { effectiveQuoteState, readQuotePreview, readSavedCheckoutPreview } from "../src/inquiry/checkoutPreview";

const controller = () => new AbortController().signal;
const response = (body: unknown, status = 200) => vi.fn<typeof fetch>().mockImplementation(async () => Response.json(body, { status }));
const quote = { public_ref: "HSK-QUOTE-1", item_label: "Fixture request", quantity: 5, status: "review" as const,
  currency: "TJS" as const, quote_revision: 1, exact_total_minor: 2888, deadline: "2030-01-01T10:00:00.000Z" };
it("keeps heading/back and a bounded loading skeleton without showing an amount", () => {
  const fragment = renderToString(<CustomerCheckout ref={quote.public_ref} lang="tj" back={() => undefined} support={() => undefined} />);
  expect(fragment).toContain("Пешниҳоди нарх");
  expect(fragment).toContain('aria-label="Бозгашт"');
  expect(fragment).toContain("Боргирии пешниҳод");
  expect(fragment).not.toContain("2888");
});
it("reads first-party quote and erases money on expiry, no pending or wrong-ref money", async () => {
  const fetcher = response(quote);
  const result = await readQuotePreview(quote.public_ref, controller(), fetcher);
  expect(result).toEqual({ status: "ready", quote });
  expect(fetcher.mock.calls[0]?.[0]).toContain("/api/v1/customer/orders/custom-requests/HSK-QUOTE-1/checkout");
  expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ cache: "no-store", credentials: "same-origin" });
  const expired = effectiveQuoteState(quote, Date.parse(quote.deadline));
  expect(expired).toEqual({ status: "expired", public_ref: quote.public_ref, item_label: quote.item_label, quantity: 5 });
  await expect(readQuotePreview("HSK-OTHER", controller(), response(quote))).rejects.toThrow();
  await expect(readQuotePreview(quote.public_ref, controller(), response({ ...quote, deadline: "not-date" }))).rejects.toThrow();
  expect(await readQuotePreview(quote.public_ref, controller(), response({}, 401))).toEqual({ status: "unauthorized" });
  expect(await readQuotePreview(quote.public_ref, controller(), response({}, 409))).toEqual({ status: "unavailable" });
});
it("loads only saved masked account fields and drops home address, not a bound order route", async () => {
  const locality = { id: "loc_fixture", label_tj: "Душанбе", label_ru: "Душанбе", available: true };
  const valid = { default_locality: locality, default_locality_unavailable: false, has_more: false,
    addresses: [{ id: "address-1", label: "Fixture", recipient_name: "Fixture person", masked_phone: "+992 **** 12",
      locality, is_default: true, street: "SHOULD-NOT-BE-KEPT" }] };
  const fetcher = response(valid);
  const result = await readSavedCheckoutPreview(controller(), fetcher);
  expect(result.status).toBe("ready");
  expect(JSON.stringify(result)).not.toMatch(/street|SHOULD-NOT-BE-KEPT/);
  expect(fetcher.mock.calls[0]?.[0]).toBe("/api/v1/customer/addresses");
  await expect(readSavedCheckoutPreview(controller(), response({ ...valid, addresses: [{ ...valid.addresses[0], masked_phone: "+992888123" }] }))).rejects.toThrow();
});
it("times out after five seconds and aborts the transport for an unresponsive quote", async () => {
  vi.useFakeTimers();
  try {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(() => new Promise(() => undefined));
    const wait = expect(readQuotePreview(quote.public_ref, controller(), fetcher)).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(5000);
    await wait;
    expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  } finally { vi.useRealTimers(); }
});
