import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  parseShopAccountPath, readShopCustomerSession, SHOP_ACCOUNT_PATHS, ShopAccountView, signOutShopCustomer,
} from "../src/account/shop-customer";
import type { ShopCustomerSession } from "../src/account/shop-customer";

const noop = () => undefined;
const render = (path: typeof SHOP_ACCOUNT_PATHS[number], session: ShopCustomerSession, lang: "tj" | "ru" = "tj") =>
  renderToString(<ShopAccountView path={path} session={session} lang={lang} navigate={noop} changeLang={noop} refreshSession={noop} />);
const fetchWith = (body: unknown, status = 200) => vi.fn<typeof fetch>().mockResolvedValue(Response.json(body, { status }));
const response = {
  authenticated: true, customer_id: "local-fixture", status: "active", acknowledgements_accepted: true,
  expires_at: "2030-01-01T00:00:00Z",
};

describe("Shop Penpot account routes", () => {
  it("recognizes only explicit canonical TJ/RU paths and no misleading prefix matches", () => {
    for (const route of SHOP_ACCOUNT_PATHS) {
      expect(parseShopAccountPath(route)).toBe(route);
      expect(parseShopAccountPath("/ru" + route + "/?ref=test")).toBe(route);
    }
    for (const bad of ["/account/orders", "/auth/callback", "/profile-else", "/settings/fake", "//settings", "/api/v1/auth/session"]) {
      expect(parseShopAccountPath(bad)).toBeNull();
    }
  });
  it("renders distinct named boards in both languages and the exact six vector tiles in order", () => {
    const tj = render("/profile", { kind: "guest" });
    expect([...tj.matchAll(/data-account-shortcut="([^"]+)"/g)].map((match) => match[1]))
      .toEqual(["orders", "favorites", "returns", "payments", "support", "addresses"]);
    expect(tj).toContain('data-account-grid="3x2"');
    expect(tj).toContain("Писандидаҳо");
    expect(render("/notifications", { kind: "guest" }, "ru")).toContain("Сообщения");
    expect(render("/settings", { kind: "guest" }, "ru")).toContain("Настройки");
    for (const path of SHOP_ACCOUNT_PATHS) for (const lang of ["tj", "ru"] as const) {
      expect(render(path, { kind: "guest" }, lang)).toContain(`data-shop-account-board="${path}"`);
      expect(render(path, { kind: "guest" }, lang)).not.toMatch(/[ўЎʻʼ]/);
    }
  });
  it("distinguishes loading, outage, authenticated unavailable and guest; no invented activity", () => {
    expect(render("/favorites", { kind: "loading" })).toContain('data-account-status="loading"');
    expect(render("/favorites", { kind: "unavailable" })).toContain("Ҳолати ҳисобро санҷида натавонистем.");
    expect(render("/favorites", { kind: "guest" })).toContain("ба ҳисоби HSK AI ворид");
    const logged = render("/favorites", { kind: "customer", status: "active", documentsAccepted: true, expiresAt: response.expires_at });
    expect(logged).toContain("Ин бахш ҳоло дастрас нест");
    expect(logged).not.toContain("Мадина");
    expect(logged).not.toContain("29 TJS");
    expect(render("/auth", { kind: "guest" })).toMatch(/<button[^>]*disabled=""[^>]*data-c11-provider="google"/);
    expect(render("/support", { kind: "guest" })).toContain("Фармоишам куҷост?");
    expect(render("/support", { kind: "guest" })).not.toContain("https://t.me/");
  });
});

describe("Shop account session", () => {
  it("reads only the first-party private session contract without persisting the in-memory ownership key", async () => {
    const fetcher = fetchWith(response);
    expect(await readShopCustomerSession(fetcher, undefined, 0)).toEqual({
      kind: "customer", status: "active", documentsAccepted: true, expiresAt: response.expires_at, ownerKey: response.customer_id,
    });
    expect(fetcher).toHaveBeenCalledWith("/api/v1/auth/session", { cache: "no-store", credentials: "same-origin" });
    expect(await readShopCustomerSession(fetchWith({ ...response, status: "restricted" }), undefined, 0))
      .toMatchObject({ kind: "customer", status: "restricted" });
    const draftScope = "b".repeat(64);
    expect(await readShopCustomerSession(fetchWith({ ...response, checkout_draft_scope: draftScope }), undefined, 0))
      .toMatchObject({ kind: "customer", checkoutDraftScope: draftScope });
    expect(await readShopCustomerSession(fetchWith({ ...response, checkout_draft_scope: "not-a-draft-scope" }), undefined, 0)).toEqual({
      kind: "customer", status: "active", documentsAccepted: true, expiresAt: response.expires_at, ownerKey: response.customer_id,
    });
  });
  it("fails closed for malformed, expired, unexpected status and outage, without faking guest", async () => {
    expect(await readShopCustomerSession(fetchWith({ authenticated: false }))).toEqual({ kind: "guest" });
    expect(await readShopCustomerSession(fetchWith(response), undefined, Date.parse(response.expires_at))).toEqual({ kind: "guest" });
    for (const fixture of [fetchWith({ authenticated: true }), fetchWith({ ...response, status: "deleted" }), fetchWith({}, 503)]) {
      expect(await readShopCustomerSession(fixture)).toEqual({ kind: "unavailable" });
    }
  });
  it("accepts log out only when the server confirms it", async () => {
    const fetcher = fetchWith({ signed_out: true });
    expect(await signOutShopCustomer(fetcher)).toBe(true);
    expect(fetcher).toHaveBeenCalledWith("/api/v1/auth/logout", { cache: "no-store", credentials: "same-origin", method: "POST" });
    expect(await signOutShopCustomer(fetchWith({ signed_out: false }))).toBe(false);
  });
});
