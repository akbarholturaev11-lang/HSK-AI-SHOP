// Step 4.6: A02.1 product list and A02.2 offer editor client, TJ/RU copy and views.
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import type { AdminOffer, AdminProductDetail, AdminProductSummary } from "@hsk-ai-shop/shared";
import { ApiError } from "../src/admin/access/api";
import { createProductsClient } from "../src/admin/products/api";
import { PRODUCTS_COPY } from "../src/admin/products/copy";
import { ProductDetailView } from "../src/admin/products/ProductsView";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function fakeFetch(responses: Array<{ status: number; json: unknown }>) {
  const calls: Call[] = [];
  const fn = (async (url: string, init: RequestInit = {}) => {
    calls.push({
      url,
      method: init.method ?? "GET",
      headers: (init.headers as Record<string, string> | undefined) ?? {},
      body: init.body === undefined ? undefined : JSON.parse(init.body as string),
    });
    const next = responses.shift();
    if (next === undefined) throw new TypeError("network");
    return new Response(JSON.stringify(next.json), { status: next.status });
  }) as unknown as typeof fetch;
  return { fn, calls };
}

const summary: AdminProductSummary = {
  id: "prd_0123456789abcdefghijkl",
  slug: "hsk1-workbook",
  title_tj: "Дафтари машқи HSK 1",
  title_ru: "Рабочая тетрадь HSK 1",
  scope: "educational",
  status: "DRAFT",
  categories: ["books"],
  revision: 1,
  updated_at: "2026-12-18T00:00:00.000Z",
  sku_count: 1,
  offer_count: 2,
  published_offer_count: 1,
  stale_offer_count: 1,
  pending_evidence_count: 2,
};

const laklakOffer: AdminOffer = {
  id: "ofr_laklak0123456789abcdef",
  sku_id: "sku_0123456789abcdefghijkl",
  channel: "laklak",
  status: "PUBLISHED",
  price_tjs_minor: 8500,
  availability_state: "in_stock",
  available_qty: 5,
  observed_at: "2026-12-18T00:00:00.000Z",
  expires_at: "2026-12-19T00:00:00.000Z",
  fresh: true,
  eta_min_days: null,
  eta_max_days: null,
  destination_ref: "https://laklak.example/item/1",
  revision: 2,
  updated_at: "2026-12-18T00:00:00.000Z",
};

const chinaOffer: AdminOffer = {
  id: "ofr_china00123456789abcdef",
  sku_id: "sku_0123456789abcdefghijkl",
  channel: "china",
  status: "DRAFT",
  price_tjs_minor: 6000,
  availability_state: "unknown",
  available_qty: null,
  observed_at: null,
  expires_at: null,
  fresh: false,
  eta_min_days: 12,
  eta_max_days: 18,
  destination_ref: null,
  revision: 1,
  updated_at: "2026-12-18T00:00:00.000Z",
};

const detail: AdminProductDetail = {
  id: summary.id,
  slug: summary.slug,
  title_tj: summary.title_tj,
  title_ru: summary.title_ru,
  description_tj: null,
  description_ru: null,
  scope: "educational",
  status: "DRAFT",
  categories: ["books"],
  tags: [],
  revision: 1,
  updated_at: summary.updated_at,
  skus: [
    {
      id: "sku_0123456789abcdefghijkl",
      variant_key: "pack=1|edition=2024",
      attributes: { edition: "2024" },
      pack_qty: 1,
      barcode: null,
      weight_g: null,
      status: "ACTIVE",
      revision: 1,
      offers: [laklakOffer, chinaOffer],
      sources: [
        {
          id: "src_0123456789abcdefghijkl",
          provider: "1688",
          listing_ref: "item-8801",
          exact_variant_ref: "var-1",
          status: "ACTIVE",
          verification_state: "UNVERIFIED",
          price_minor: 1500,
          currency: "CNY",
          availability: "unknown",
          qty: null,
          observed_at: null,
          expires_at: null,
          usable: false,
          revision: 1,
        },
      ],
    },
  ],
  pending_jobs: [
    {
      id: "job_0123456789abcdefghijkl",
      kind: "catalog.prepare_offer",
      state: "QUEUED",
      target_kind: "sku",
      target_ref: "sku_0123456789abcdefghijkl",
      blocker_code: null,
    },
  ],
};

const publishedReceipt = {
  offer_id: laklakOffer.id, product_id: summary.id, channel: "laklak",
  canonical_url: "/p/hsk1-workbook", offer_revision: 2, product_revision: 2,
  website_published: true, policy_revision: 1, contribution_margin_bps: null,
  social_status: "not_dispatched", social_job_id: null,
};

describe("A02.2 LakLak publication receipt", () => {
  it.each([
    { evaluation: { eligible: true, blockers: [] } },
    { receipt: { ...publishedReceipt, offer_id: chinaOffer.id } },
    { receipt: { ...publishedReceipt, product_id: "prd_differentfixturex1234" } },
    { receipt: { ...publishedReceipt, offer_revision: 3 } },
    { receipt: { ...publishedReceipt, product_revision: 3 } },
    { receipt: { ...publishedReceipt, channel: "china" } },
    { receipt: { ...publishedReceipt, canonical_url: "/p/other-fixture" } },
    { receipt: { ...publishedReceipt, website_published: false } },
    { receipt: { ...publishedReceipt, social_status: "dispatched" } },
  ])("does not treat an unrelated HTTP 200 response as this website publication: %#", async (body) => {
    const { fn, calls } = fakeFetch([{ status: 200, json: body }]);
    const client = createProductsClient({ fetch: fn });
    const result = client.publishLaklak(laklakOffer.id, 1, "ofr_test_key_00000001", summary, 1);
    await expect(result).rejects.toMatchObject({ code: "bad_response", status: 200 });
    expect(calls).toHaveLength(1);
  });

  it("accepts only the existing exact website-only receipt and sends one existing operation", async () => {
    const { fn, calls } = fakeFetch([{ status: 200, json: { receipt: publishedReceipt } }]);
    const client = createProductsClient({ fetch: fn });
    await expect(client.publishLaklak(laklakOffer.id, 1, "ofr_test_key_00000001", summary, 1)).resolves.toBeUndefined();
    expect(calls).toEqual([{
      url: `/api/v1/owner/offers/${laklakOffer.id}/publish`, method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": "ofr_test_key_00000001" },
      body: { expected_revision: 1, expected_product_revision: 1, expected_sku_revision: 1, dispatch_social: false },
    }]);
  });
});

describe("4.6 products client & TJ/RU copy", () => {
  it("lists products, saves offers with Idempotency-Key, and surfaces revision_conflict", async () => {
    const f = fakeFetch([
      { status: 200, json: { products: [summary] } },
      { status: 200, json: { offer: { ...chinaOffer, revision: 2, price_tjs_minor: 6200 } } },
      { status: 409, json: { error: { code: "revision_conflict" } } },
    ]);
    const client = createProductsClient({ fetch: f.fn, newKey: () => "ofr_test_key_00000001" });

    expect(await client.listProducts()).toEqual([summary]);
    const updated = await client.editOffer(chinaOffer.id, { expected_revision: 1, price_tjs_minor: 6200 });
    expect(updated.revision).toBe(2);
    expect(f.calls[1]?.headers["Idempotency-Key"]).toBe("ofr_test_key_00000001");

    const err = await client.editOffer(laklakOffer.id, { expected_revision: 1, availability_state: "out_of_stock" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("revision_conflict");
  });

  it("keeps TJ/RU copy complete with no Uzbek characters", () => {
    expect(Object.keys(PRODUCTS_COPY.ru).sort()).toEqual(Object.keys(PRODUCTS_COPY.tj).sort());
    expect(JSON.stringify(PRODUCTS_COPY)).not.toMatch(/[ўЎʻʼ]/);
  });

  it("keeps existing channel editors while hiding private/stale source facts and exposing pending evidence", () => {
    const html = renderToString(
      <ProductDetailView
        product={detail}
        lang="tj"
        busyOffer={null}
        notices={{ [laklakOffer.id]: "conflict" }}
        onBack={() => undefined}
        onReload={() => undefined}
        onSaveOffer={async () => undefined}
      />,
    );
    expect(html).toContain(PRODUCTS_COPY.tj.channelLaklak);
    expect(html).toContain(PRODUCTS_COPY.tj.channelChina);
    expect(html).toContain("1688");
    expect(html).not.toContain("item-8801");
    expect(html).not.toContain("var-1");
    expect(html).toContain("Таҳрири маҳсулот");
    expect(html).toContain("Нарх ва манбаъ");
    expect(html).not.toContain("15.00 CNY");
    expect(html).not.toContain("85.00 TJS"); // expired despite server freshness flag
    expect(html).toContain("catalog.prepare_offer");
    expect(html).toContain(PRODUCTS_COPY.tj.conflict);
    expect(html).toContain(PRODUCTS_COPY.tj.laklakReadOnlyNote);
  });
});

it("creates only a canonical product via the existing authenticated owner catalog API", async () => {
  const f = fakeFetch([
    { status: 201, json: { product_id: summary.id } },
    { status: 200, json: { product_id: summary.id } },
    { status: 201, json: { product_id: "invalid" } },
  ]);
  const client = createProductsClient({ fetch: f.fn });
  const input = { slug: "hsk1-workbook", title_tj: summary.title_tj, title_ru: summary.title_ru, categories: ["books"] };
  const key = "owner_draft_key_00000001";
  expect(await client.createDraft(input, key)).toBe(summary.id);
  expect(await client.createDraft(input, key)).toBe(summary.id);
  expect(f.calls.slice(0,2)).toEqual([0,1].map(()=>({ url: "/api/v1/owner/products", method: "POST", headers: {
    "Content-Type": "application/json", "Idempotency-Key": key,
  }, body: input })));
  await expect(client.createDraft(input, key)).rejects.toMatchObject({ code: "bad_response" });
});

it("saves corrected product text against the exact revision, and trusts only the matching reply", async () => {
  const f = fakeFetch([
    { status: 200, json: { product_id: summary.id, revision: 5 } },
    { status: 200, json: { product_id: summary.id, revision: 9 } },
  ]);
  const client = createProductsClient({ fetch: f.fn });
  const body = { expected_revision: 4, title_tj: "Дафтар", title_ru: "Тетрадь", description_tj: "Дафтар, 60 варақ", description_ru: null, categories: ["writing"] };
  await client.editText(summary.id, body, "owner_text_key_0000001");
  expect(f.calls[0]).toMatchObject({ url: `/api/v1/owner/products/${summary.id}`, method: "POST", body });
  await expect(client.editText(summary.id, body, "owner_text_key_0000002")).rejects.toMatchObject({ code: "bad_response" });
});
