import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { parseStorefrontRoute } from "../src/App";
import { isPrivateClientRoute } from "../src/seo";
import {
  RewardsView,
  inspectPublicQrCode,
  readFragmentParam,
  redeemMilestoneProof,
  requestQrHandoff,
  safeExternalUrl,
} from "../src/rewards";

describe("Customer P7 Rewards route, SSR copy & API flows (Tasks 18.4–18.5)", () => {
  it("parses /rewards and /ru/rewards as private noindex routes", () => {
    expect(parseStorefrontRoute("/rewards")).toEqual({ kind: "rewards", basePath: "/rewards", lang: "tj" });
    expect(parseStorefrontRoute("/ru/rewards")).toEqual({ kind: "rewards", basePath: "/rewards", lang: "ru" });
    expect(isPrivateClientRoute("/rewards")).toBe(true);
    expect(isPrivateClientRoute("/ru/rewards")).toBe(true);
  });

  it("renders TJ and RU rewards screen without Uzbek characters", () => {
    const tjHtml = renderToString(
      <RewardsView
        lang="tj"
        offline={false}
        session={{ kind: "guest" }}
        onBack={() => undefined}
        onSignIn={() => undefined}
      />,
    );
    const ruHtml = renderToString(
      <RewardsView
        lang="ru"
        offline={false}
        session={{ kind: "guest" }}
        onBack={() => undefined}
        onSignIn={() => undefined}
      />,
    );
    expect(tjHtml).toContain("Мукофотҳо ва QR");
    expect(tjHtml).toContain("Рамзи QR барои HSK AI PRO");
    expect(tjHtml).not.toMatch(/[ўЎ]/);
    expect(ruHtml).toContain("Награды и QR");
    expect(ruHtml).toContain("QR-код для HSK AI PRO");
    expect(ruHtml).not.toMatch(/[ўқғҳЎҚҒҲ]/);
  });

  it("extracts fragment tokens and blocks non-HTTPS external handoff URLs", () => {
    expect(readFragmentParam("#qr=HSKP-TEST123456", "qr")).toBe("HSKP-TEST123456");
    expect(readFragmentParam("#milestone=a.b.c", "milestone")).toBe("a.b.c");
    expect(readFragmentParam("", "qr")).toBeNull();
    expect(safeExternalUrl("https://hskai.app/shop-rewards#qr=abc")).toBe("https://hskai.app/shop-rewards#qr=abc");
    expect(safeExternalUrl("javascript:alert(1)")).toBeNull();
    expect(safeExternalUrl("http://evil.example/x")).toBeNull();
  });

  it("previews QR non-consumingly, requests signed HSK AI handoff, and redeems milestone proof", async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/v1/public/rewards/unit/HSKP-TEST123456")) {
        return new Response(
          JSON.stringify({
            status: "available",
            consumedByScan: false,
            handoff_available: true,
            benefit: {
              titleTj: "Тахфифи 20% барои HSK AI PRO",
              titleRu: "Скидка 20% на HSK AI PRO",
              summaryTj: "Бо рамзи QR",
              summaryRu: "По QR-коду",
              benefitType: "pro_discount_pct",
              benefitValue: 20,
              expiresAt: "2027-01-01T00:00:00.000Z",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/api/v1/public/rewards/unit/handoff") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            outcome: "ready",
            handoff_token: "signed.p7.token",
            parent_claim_url: "https://hskai.app/shop-rewards#qr=signed.p7.token",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/api/v1/customer/rewards/milestones/redeem") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            outcome: "granted",
            grant: {
              grantId: "mcg_1",
              campaignId: "rcmp_1",
              milestoneCode: "streak:7",
              couponCode: "LAKLAK-7DAYS-999",
              validUntil: "2027-01-01T00:00:00.000Z",
              state: "GRANTED",
              copyCountsAsRedemption: false,
              grantedAt: "2026-12-30T10:00:00.000Z",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ error: { code: "forbidden" } }), { status: 403 });
    });

    const preview = await inspectPublicQrCode("HSKP-TEST123456", fetcher as unknown as typeof fetch);
    expect(preview.kind).toBe("ok");
    if (preview.kind === "ok") {
      expect(preview.preview.status).toBe("available");
      expect(preview.preview.consumedByScan).toBe(false);
      expect(preview.preview.handoff_available).toBe(true);
    }

    const handoff = await requestQrHandoff("HSKP-TEST123456", fetcher as unknown as typeof fetch);
    expect(handoff).toEqual({
      kind: "ready",
      parentClaimUrl: "https://hskai.app/shop-rewards#qr=signed.p7.token",
    });

    const redeemed = await redeemMilestoneProof("a.b.c", fetcher as unknown as typeof fetch);
    expect(redeemed.kind).toBe("ok");
    if (redeemed.kind === "ok") {
      expect(redeemed.outcome).toBe("granted");
      expect(redeemed.grant.couponCode).toBe("LAKLAK-7DAYS-999");
      expect(redeemed.grant.copyCountsAsRedemption).toBe(false);
    }

    const disabled = await inspectPublicQrCode("HSKP-OFF0000000", fetcher as unknown as typeof fetch);
    expect(disabled).toEqual({ kind: "disabled" });
  });
});
