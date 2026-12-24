// PLAN §3A: the /auth page, its two documents and the start request.
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { readShopCustomerSession, ShopAccountView, signInNotice, type ShopCustomerSession } from "../src/account/shop-customer";
import { LEGAL_DOCUMENT_VERSION } from "@hsk-ai-shop/shared";
import { LegalDocument } from "../src/account/shop-customer/LegalDocument";
import { acceptShopDocuments, startShopSignIn } from "../src/account/shop-customer/session";
import { ShopSignIn } from "../src/account/shop-customer/SignIn";

const noop = () => undefined;
const documents = { termsVersion: LEGAL_DOCUMENT_VERSION, privacyVersion: LEGAL_DOCUMENT_VERSION };
const wire = { terms_version: LEGAL_DOCUMENT_VERSION, privacy_version: LEGAL_DOCUMENT_VERSION };
const reply = (body: unknown, status = 200) => vi.fn<typeof fetch>().mockResolvedValue(Response.json(body, { status }));
const sheet = (props: Partial<Parameters<typeof ShopSignIn>[0]> = {}) => renderToString(<ShopSignIn lang="tj" documents={documents}
  knownOwner={false} returnPath="/orders" onBack={noop} refreshSession={noop} {...props} />);
const customer: ShopCustomerSession = {
  kind: "customer", status: "active", documentsAccepted: true, expiresAt: "2030-01-01T00:00:00Z", signIn: documents,
};
const auth = (session: ShopCustomerSession) => renderToString(<ShopAccountView path="/auth" lang="tj" session={session}
  navigate={noop} changeLang={noop} refreshSession={noop} />);

describe("sign-in is open only when the server says so", () => {
  it("reads the document versions, and a damaged value reads as closed", async () => {
    expect(await readShopCustomerSession(reply({ authenticated: false, sign_in: wire }))).toEqual({ kind: "guest", signIn: documents });
    for (const sign_in of [undefined, null, {}, { terms_version: "", privacy_version: "x" }]) {
      expect(await readShopCustomerSession(reply({ authenticated: false, sign_in }))).toEqual({ kind: "guest" });
    }
    expect(await readShopCustomerSession(reply({ authenticated: true, customer_id: "c", status: "active", acknowledgements_accepted: true,
      expires_at: "2030-01-01T00:00:00Z", sign_in: wire }), undefined, 0)).toMatchObject({ kind: "customer", signIn: documents });
  });
  it("keeps both methods closed without it, and offers a signed-in buyer no second sign-in", () => {
    expect(auth({ kind: "guest" })).toContain("Воридшавӣ ба мағоза ҳоло дастрас нест.");
    const signedIn = auth(customer);
    expect(signedIn).toContain("Ҳисоби тасдиқшуда");
    expect(signedIn).not.toContain("Google");
  });
});

describe("the sign-in page", () => {
  it("starts with two empty boxes and closed buttons, in TJ and RU", () => {
    for (const lang of ["tj", "ru"] as const) {
      const html = sheet({ lang });
      expect(html.match(/type="checkbox"/g)).toHaveLength(2);
      expect(html).not.toContain('checked=""');
      expect(html.match(/<button[^>]*disabled=""[^>]*data-c11-provider="(google|telegram)"|<button[^>]*data-c11-provider="(google|telegram)"[^>]*disabled=""/g)).toHaveLength(2);
      expect(html).toContain(`href="${lang === "ru" ? "/ru" : ""}/legal/terms?v=${LEGAL_DOCUMENT_VERSION}"`);
      expect(html).not.toMatch(/[ўЎʻʼ]/);
    }
    expect(sheet({ knownOwner: true })).not.toContain("data-c11-provider");
  });
  it("explains a sign-in that came back without a session, and ignores any other value", () => {
    expect(sheet({ notice: signInNotice("failed") })).toContain("Воридшавӣ анҷом нашуд.");
    expect(sheet({ lang: "ru", notice: signInNotice("documents") })).toContain("сначала примите оба документа");
    for (const value of [null, "complete", "constructor", "<b>"]) expect(signInNotice(value)).toBeUndefined();
  });
  it("shows a document only under the version the server records", () => {
    for (const lang of ["tj", "ru"] as const) for (const document of ["terms", "privacy"] as const) {
      const html = renderToString(<LegalDocument lang={lang} document={document} requiredVersion={LEGAL_DOCUMENT_VERSION} onBack={noop} />);
      expect(html).toContain(`data-shop-legal="${document}"`);
      expect(html).not.toMatch(/[ўЎʻʼ]/);
      for (const requiredVersion of [undefined, "2030-01-01"]) {
        expect(renderToString(<LegalDocument lang={lang} document={document} requiredVersion={requiredVersion} onBack={noop} />))
          .not.toContain("data-shop-legal");
      }
    }
  });
});

describe("the start request", () => {
  const input = { method: "google", returnPath: "/ru/orders", documents } as const;
  it("sends the choice and the accepted versions, and follows only the HSK AI sign-in address", async () => {
    const url = "https://hskai.example/oauth/authorize?state=x";
    const fetcher = reply({ authorization_url: url, expires_at: "2030-01-01T00:00:00Z" });
    expect(await startShopSignIn(input, fetcher)).toEqual({ ok: true, url });
    const [path, init] = fetcher.mock.calls[0] ?? [];
    expect(path).toBe("/api/v1/auth/start");
    expect(JSON.parse(String(init?.body))).toEqual({ method_hint: "google", return_path: "/ru/orders", acknowledgements_accepted: true, ...wire });
    for (const authorization_url of ["http://hskai.example/oauth/authorize", "javascript:alert(1)", "https://hskai.example/other", "x"]) {
      expect(await startShopSignIn(input, reply({ authorization_url }))).toEqual({ ok: false, reason: "unavailable" });
    }
  });
  it("tells changed documents from an outage", async () => {
    expect(await startShopSignIn(input, reply({}, 409))).toEqual({ ok: false, reason: "documents_changed" });
    expect(await startShopSignIn(input, reply({}, 403))).toEqual({ ok: false, reason: "unavailable" });
    expect(await startShopSignIn(input, vi.fn<typeof fetch>().mockRejectedValue(new TypeError("down")))).toEqual({ ok: false, reason: "unavailable" });
    expect(await acceptShopDocuments(documents, reply({}, 409))).toBe(false);
    expect(await acceptShopDocuments(documents, reply({ accepted: true }))).toBe(true);
  });
});
