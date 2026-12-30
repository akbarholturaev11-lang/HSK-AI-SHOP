import { expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { BoundCheckoutAgreement, contactAction } from "../src/inquiry/BoundCheckoutAgreement";
import { CheckoutFrame } from "../src/inquiry/CheckoutFrame";
import { CheckoutQuoteCosts, CustomerCheckout } from "../src/inquiry/CustomerCustomCheckout";
import { readPickupDraft, savePickupDraft } from "../src/inquiry/CheckoutPickupDraft";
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
  expect(fetcher.mock.calls[0]?.[0]).toBe("/api/v1/customer/orders/custom-requests/HSK-QUOTE-1/checkout?breakdown=1&decisions=1");
  expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ cache: "no-store", credentials: "same-origin" });
  const detailedQuote = { ...quote, service_fee_minor: 445, shipping_estimate_minor: 725 };
  expect(await readQuotePreview(quote.public_ref, controller(), response(detailedQuote))).toEqual({ status: "ready", quote: detailedQuote });
  const expired = effectiveQuoteState(detailedQuote, Date.parse(quote.deadline));
  expect(expired).toEqual({ status: "expired", public_ref: quote.public_ref, item_label: quote.item_label, quantity: 5 });
  await expect(readQuotePreview("HSK-OTHER", controller(), response(quote))).rejects.toThrow();
  await expect(readQuotePreview(quote.public_ref, controller(), response({ ...quote, deadline: "not-date" }))).rejects.toThrow();
  expect(await readQuotePreview(quote.public_ref, controller(), response({}, 401))).toEqual({ status: "unauthorized" });
  expect(await readQuotePreview(quote.public_ref, controller(), response({}, 409))).toEqual({ status: "unavailable" });
});
it("shows authoritative fee, estimated delivery and unchanged quote total separately in TJ and RU", () => {
  const quoted = { ...quote, service_fee_minor: 445, shipping_estimate_minor: 725 };
  for (const lang of ["tj", "ru"] as const) {
    const html = renderToString(<CheckoutQuoteCosts quote={quoted} lang={lang} />);
    expect(html).toContain(lang === "tj" ? "Ҳаққи хизмат" : "Плата за услугу");
    expect(html).toContain(lang === "tj" ? "Расонидан (тахминӣ)" : "Доставка (оценка)");
    expect(html).toContain(lang === "tj" ? "Ҳамагӣ" : "Итого");
    expect(html).toMatch(/4[.,]45 TJS/);
    expect(html).toMatch(/7[.,]25 TJS/);
    expect(html).toMatch(/28[.,]88 TJS/);
    expect(html.match(/TJS/g)).toHaveLength(3);
  }
  const legacy = renderToString(<CheckoutQuoteCosts quote={quote} lang="ru" />);
  expect(legacy).not.toMatch(/Плата за услугу|Доставка|>0 TJS/);
  expect(legacy).toMatch(/28[.,]88 TJS/);
  const onlyShipping = renderToString(<CheckoutQuoteCosts quote={{ ...quote, shipping_estimate_minor: 725 }} lang="ru" />);
  expect(onlyShipping).toContain("Доставка (оценка)");
  expect(onlyShipping).not.toContain("Плата за услугу");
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


it("restores only the same owned pickup scope without storing private checkout fields", () => {
  let state: unknown = { scroll: 27 };
  vi.stubGlobal("window", { history: { get state() { return state; }, replaceState(value: unknown) { state = value; } } });
  const scope = { ref: quote.public_ref, quoteRevision: 2, boundCity: "loc_a", sessionScope: "a".repeat(64) };
  try {
    savePickupDraft(scope, "loc_b");
    expect(state).toEqual({ scroll: 27, shopPickupPreview: { ...scope, locality: "loc_b" } });
    expect(readPickupDraft(scope, scope.boundCity)).toBe("loc_b");
    for (const changed of [
      { ...scope, ref: "HSK-QUOTE-OTHER" },
      { ...scope, quoteRevision: 3 },
      { ...scope, boundCity: "loc_c" },
      { ...scope, sessionScope: "b".repeat(64) },
    ]) expect(readPickupDraft(changed, changed.boundCity)).toBe(changed.boundCity);
    expect(readPickupDraft(undefined, scope.boundCity)).toBe(scope.boundCity);
    savePickupDraft(scope, scope.boundCity);
    expect(state).toEqual({ scroll: 27 });
    state = { shopPickupPreview: { ref: scope.ref, locality: "loc_b" } };
    expect(readPickupDraft(scope, scope.boundCity)).toBe(scope.boundCity);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps single-action checkout header support button accessible by data-testid and aria-label in TJ and RU", () => {
  for (const lang of ["tj", "ru"] as const) {
    const label = lang === "ru" ? "Связаться с нами" : "Тамос бо мо";
    const single = renderToString(
      <BoundCheckoutAgreement
        quote={quote}
        costs={<CheckoutQuoteCosts quote={quote} lang={lang} />}
        lang={lang}
        back={() => undefined}
        support={() => undefined}
        fetcher={response({ state: "unavailable" })}
        refreshQuote={() => undefined}
      />,
    );
    expect(single).toContain('data-testid="checkout-more"');
    expect(single).toContain(`aria-label="${label}"`);
    expect(single).not.toContain("aria-expanded");

    const menu = renderToString(
      <CheckoutFrame
        lang={lang}
        back={() => undefined}
        actions={[contactAction(lang, () => undefined), { id: "city", label: "City", onSelect: () => undefined }]}
      >
        <p>body</p>
      </CheckoutFrame>,
    );
    expect(menu).toContain('data-testid="checkout-more"');
    expect(menu).toContain(`aria-label="${lang === "ru" ? "Ещё" : "Амалҳои дигар"}"`);
    expect(menu).toContain('aria-expanded="false"');
  }
});
