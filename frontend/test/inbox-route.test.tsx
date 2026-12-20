import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { InboxRouteContent, loadCustomerInbox } from "../src/inbox";
import type { CustomerInbox } from "@hsk-ai-shop/shared";

const today = new Date("2026-12-20T10:00:00Z");
const noop = () => undefined;
const projection: CustomerInbox = {
  scope: "complete", unread_count: 1, has_more: false,
  items: [
    { id: "inb_fixture_hello", category: "orders", title_tj: "Дархост қабул шуд", body_tj: "Паём", title_ru: "Запрос принят",
      body_ru: "Сообщение", created_at: today.toISOString(), unread: true, destination: "/orders" },
    { id: "inb_fixture_prior", category: "offers", title_tj: "Пешниҳод", body_tj: "Паём", title_ru: "Предложение",
      body_ru: "Сообщение", created_at: "2026-12-17T09:00:00Z", unread: false, destination: "/" },
  ],
};
const draw = (props: Partial<Parameters<typeof InboxRouteContent>[0]>) => renderToString(
  <InboxRouteContent lang="tj" filter="all" onFilter={noop} state={{ kind: "ready", data: projection }} navigate={noop} onRetry={noop} now={today} {...props} />,
);

it("shows native board filter labels, meaningful date grouping and exact website unread state", () => {
  const tj = draw({});
  expect(tj).toContain("Имрӯз");
  expect(tj).toContain("Дархост қабул шуд");
  expect(tj.match(/Хонда нашудааст/g)).toHaveLength(1);
  expect(tj).toContain("2026-12-17T09:00:00Z");
  expect(tj).toMatch(/disabled=""[^>]*>Ҳамаро хондам/);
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
