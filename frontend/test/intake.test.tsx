// Step 5.1. A02.3 verified owner intake UI & client tests.
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { IntakeDraft, IntakeSearchProduct } from "@hsk-ai-shop/shared";
import { createIntakeClient } from "../src/admin/intake/api";
import { INTAKE_COPY } from "../src/admin/intake/copy";
import { IntakeView } from "../src/admin/intake/IntakeView";

const SAMPLE_PRODUCT: IntakeSearchProduct = {
  id: "prd_0123456789abcdefghijkl",
  slug: "hsk1-copybook",
  title_tj: "Дафтари HSK1",
  title_ru: "Прописи HSK1",
  scope: "educational",
  status: "DRAFT",
  skus: [
    {
      id: "sku_0123456789abcdefghijkl",
      variant_key: "pack=10|size=a5",
      pack_qty: 10,
      channels: ["laklak"],
    },
  ],
};

const SAMPLE_DRAFT: IntakeDraft = {
  job_id: "job_0123456789abcdefghijkl",
  state: "BLOCKED",
  revision: 3,
  channel: "china",
  product_id: SAMPLE_PRODUCT.id,
  sku_id: null,
  offer_id: null,
  source_id: null,
  source_url: "https://1688.example/offer/1001.html",
  provider: "1688",
  listing_ref: "1001",
  exact_variant_ref: "a5-pack10",
  pack_qty: 10,
  attributes: { size: "a5" },
  price_minor: 2500,
  currency: "CNY",
  price_basis: "normal_payable",
  cargo_cost_minor: 600,
  availability_state: "in_stock",
  available_qty: 40,
  evidence_ids: [],
  missing_fields: ["evidence"],
  chinese_keywords: ["汉字字帖 田字格 练习本", "HSK1 汉语学习"],
  blocker_code: "missing_evidence",
  mismatch_warning: null,
  candidate_product_ids: [],
  candidate_sku_ids: [],
  created_at: "2026-12-18T00:00:00.000Z",
  updated_at: "2026-12-18T00:00:00.000Z",
};

describe("step 5.1 — A02.3 intake view and API client", () => {
  it("renders TJ-first search results, missing fields, blocker and copyable Chinese keywords", () => {
    const html = renderToString(
      <IntakeView
        lang="tj"
        searchQuery="HSK1"
        searchResults={[SAMPLE_PRODUCT]}
        drafts={[SAMPLE_DRAFT]}
      />,
    );
    expect(html).toContain(INTAKE_COPY.tj.title);
    expect(html).toContain("Дафтари HSK1");
    expect(html).toContain("missing_evidence");
    expect(html).toContain("evidence");
    expect(html).toContain("汉字字帖 田字格 练习本");
  });

  it("renders RU copy and channel mismatch warning when flagged", () => {
    const mismatchDraft: IntakeDraft = {
      ...SAMPLE_DRAFT,
      blocker_code: "channel_mismatch",
      mismatch_warning: "channel_mismatch",
    };
    const html = renderToString(
      <IntakeView
        lang="ru"
        searchQuery=""
        searchResults={[]}
        drafts={[mismatchDraft]}
      />,
    );
    expect(html).toContain(INTAKE_COPY.ru.title);
    expect(html).toContain(INTAKE_COPY.ru.mismatchWarning);
    expect(html).toContain("channel_mismatch");
  });

  it.each(["tj", "ru"] as const)("shows specific pack verification guidance (%s)", (lang) => {
    const html = renderToString(<IntakeView lang={lang} searchQuery="" searchResults={[]} drafts={[{
      ...SAMPLE_DRAFT, blocker_code: "ambiguous_pack", missing_fields: ["pack_qty"], mismatch_warning: "pack_mismatch",
    }]} />);
    expect(html).toContain(INTAKE_COPY[lang].packMismatchWarning);
    expect(html).not.toContain(INTAKE_COPY[lang].mismatchWarning);
  });

  it("sends Idempotency-Key on submit/resume and parses typed responses", async () => {
    const calls: Array<{ url: string; method: string; key: string | null }> = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const headers = new Headers(init?.headers);
      calls.push({ url, method: init?.method ?? "GET", key: headers.get("Idempotency-Key") });
      if (url.startsWith("/api/v1/owner/intake/search")) {
        return new Response(JSON.stringify({ products: [SAMPLE_PRODUCT] }), { status: 200 });
      }
      if (url === "/api/v1/owner/intake" && init?.method === "POST") {
        return new Response(JSON.stringify({ draft: SAMPLE_DRAFT }), { status: 201 });
      }
      if (url.endsWith("/resume")) {
        return new Response(
          JSON.stringify({
            draft: { ...SAMPLE_DRAFT, state: "SUCCEEDED", blocker_code: null, missing_fields: [], revision: 6 },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ error: { code: "not_found" } }), { status: 404 });
    };

    const client = createIntakeClient(fakeFetch);
    const found = await client.searchProducts("HSK1");
    expect(found).toHaveLength(1);

    const started = await client.submit({ channel: "china", product_id: SAMPLE_PRODUCT.id }, "intake_key_0123456789");
    expect(started.blocker_code).toBe("missing_evidence");

    const resumed = await client.resume(
      started.job_id,
      { expected_revision: started.revision, evidence_ids: ["ev_0123456789abcdefghijkl"] },
      "intake_key_9876543210",
    );
    expect(resumed.state).toBe("SUCCEEDED");
    expect(calls.map((c) => c.key)).toEqual([null, "intake_key_0123456789", "intake_key_9876543210"]);
  });
});
