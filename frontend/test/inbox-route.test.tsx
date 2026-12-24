import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { InboxRouteContent, loadCustomerInbox } from "../src/inbox";
import { markCustomerInboxRead, resolveCustomerInboxDestination } from "../src/inbox/InboxRoutePanel";
import type { CustomerInbox } from "@hsk-ai-shop/shared";

const today = new Date("2026-12-20T10:00:00Z");
const noop = () => undefined;
const notice: CustomerInbox["items"][number] = {
  id: "inb_fixture_hello", category: "orders", title_tj: "Дархост қабул шуд", body_tj: "Паём", title_ru: "Запрос принят",
  body_ru: "Сообщение", created_at: today.toISOString(), unread: true, destination: "/orders",
};
const offer: CustomerInbox["items"][number] = {
  id: "inb_fixture_prior", category: "offers", title_tj: "Пешниҳод", body_tj: "Паём", title_ru: "Предложение",
  body_ru: "Сообщение", created_at: "2026-12-17T09:00:00Z", unread: false, destination: "/",
};
const projection: CustomerInbox = { scope: "complete", unread_count: 1, has_more: false, items: [notice, offer] };
const draw = (props: Partial<Parameters<typeof InboxRouteContent>[0]>) => renderToString(
  <InboxRouteContent lang="tj" filter="all" onFilter={noop} state={{ kind: "ready", data: projection }} open={noop} onRetry={noop} onMarkAll={noop} now={today} {...props} />,
);

it("shows native board filter labels, meaningful date grouping and exact website unread state", () => {
  const tj = draw({});
  expect(tj).toContain("Имрӯз");
  expect(tj).toContain("Дархост қабул шуд");
  expect(tj.match(/Хонда нашудааст/g)).toHaveLength(1);
  expect(tj).toContain("2026-12-17T09:00:00Z");
  expect(tj).toMatch(/<button type="button" class[^>]*>Ҳамаро хондам/);
  // Nothing unread leaves nothing to mark, and a failed mark says so.
  expect(draw({ state: { kind: "ready", data: { ...projection, items: [offer] } } })).not.toContain("Ҳамаро хондам");
  expect(draw({ marking: "failed" })).toContain("Қайд нашуд");
  expect(draw({ lang: "ru" })).toContain("Запрос принят");
  expect(draw({ restricted: true, state: { kind: "loading" } })).not.toContain("Пешниҳодҳо");
});
it("does not conflate loading and outage with a verified empty inbox", () => {
  const loading = draw({ state: { kind: "loading" } });
  expect(loading).toContain("Боргирии паёмҳо");
  expect(loading).not.toContain("ҳоло паём нест");
  expect(draw({ state: { kind: "unavailable" } })).toContain("Паёмҳо бор нашуданд");
  expect(draw({ state: { kind: "ready", data: { ...projection, items: [] } } })).toContain("ҳоло паём нест");
});
it("validates private first-party data before display and rejects missing read fields", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(projection)).mockResolvedValueOnce(Response.json({ items: [] }));
  expect(await loadCustomerInbox("orders", undefined, fetcher)).toEqual(projection);
  expect(fetcher).toHaveBeenCalledWith("/api/v1/customer/inbox?filter=orders", { cache: "no-store", credentials: "same-origin" });
  await expect(loadCustomerInbox("all", undefined, fetcher)).rejects.toThrow();
});
it("resolves the owner-scoped order action only on click; legacy/missing targets fall back", async () => {
  const signal = new AbortController().signal;
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ destination: "/orders/HSK-OPEN-REF/checkout" }))
    .mockResolvedValueOnce(Response.json({ destination: "/support/history" }))
    .mockResolvedValueOnce(Response.json({}, { status: 404 }));
  expect(await resolveCustomerInboxDestination(notice, signal, fetcher)).toBe("/orders/HSK-OPEN-REF/checkout");
  expect(fetcher.mock.calls[0]).toMatchObject([`/api/v1/customer/inbox/${notice.id}/destination`, { cache: "no-store", credentials: "same-origin" }]);
  expect(await resolveCustomerInboxDestination(notice, signal, fetcher)).toBe("/orders");
  expect(await resolveCustomerInboxDestination(notice, signal, fetcher)).toBe("/orders");
  expect(await resolveCustomerInboxDestination(offer, signal, fetcher)).toBe("/");
  expect(fetcher).toHaveBeenCalledTimes(3);
});
it("aborts a pending destination lookup when the view changes instead of opening a stale target", async () => {
  const caller = new AbortController();
  const fetcher = vi.fn<typeof fetch>().mockImplementation(() => new Promise(() => undefined));
  const request = resolveCustomerInboxDestination(notice, caller.signal, fetcher);
  const rejection = expect(request).rejects.toMatchObject({ name: "AbortError" });
  await Promise.resolve();
  caller.abort();
  await rejection;
  expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
});
it("marks one opened notice, or only what was on screen, through the owner-scoped routes", async () => {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ unread_count: 0 }));
  expect(await markCustomerInboxRead({ only: notice.id }, fetcher, true)).toBe(0);
  expect(await markCustomerInboxRead({ through: notice.id, filter: "orders" }, fetcher)).toBe(0);
  expect(fetcher.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
    [`/api/v1/customer/inbox/${notice.id}/read`, "PUT", undefined],
    ["/api/v1/customer/inbox/read", "PUT", JSON.stringify({ through: notice.id, filter: "orders" })],
  ]);
  await expect(markCustomerInboxRead({ only: notice.id }, vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 500 })))).rejects.toThrow();
});
