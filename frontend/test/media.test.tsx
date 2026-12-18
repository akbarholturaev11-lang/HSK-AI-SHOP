// Step 5.2. Frontend tests for SKU media provenance, rights and square WebP review.
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { SkuMedia } from "@hsk-ai-shop/shared";
import { createMediaClient } from "../src/admin/media/api";
import { MediaView } from "../src/admin/media/MediaView";
import { ApiError } from "../src/admin/access/api";

const APPROVED_ITEM: SkuMedia = {
  id: "med_AAAAAAAAAAAAAAAAAAAAAA",
  sku_id: "sku_BBBBBBBBBBBBBBBBBBBBBB",
  evidence_id: "ev_CCCCCCCCCCCCCCCCCCCCCC",
  source_id: "src_DDDDDDDDDDDDDDDDDDDDDD",
  source_material_revision: 2,
  rights_state: "VERIFIED_OWNED",
  rights_note: "Studio photo",
  accuracy_state: "APPROVED",
  accuracy_blocker: null,
  status: "APPROVED",
  exact_color: "#c83e2b",
  alt_tj: "Дафтари HSK сурх",
  alt_ru: "Тетрадь HSK красная",
  webp_width: 512,
  webp_height: 512,
  webp_byte_size: 84,
  webp_sha256: "a".repeat(64),
  preserved_rgb: "#c83e2b",
  public_renderable: true,
  sort_order: 0,
  revision: 2,
  created_at: "2026-12-18T00:00:00Z",
  updated_at: "2026-12-18T00:05:00Z",
};

const BLOCKED_ITEM: SkuMedia = {
  ...APPROVED_ITEM,
  id: "med_EEEEEEEEEEEEEEEEEEEEEE",
  evidence_id: "ev_FFFFFFFFFFFFFFFFFFFFFF",
  accuracy_state: "MISMATCHED",
  accuracy_blocker: "accessory_added",
  status: "BLOCKED",
  webp_width: null,
  webp_height: null,
  webp_byte_size: null,
  webp_sha256: null,
  preserved_rgb: null,
  public_renderable: false,
};

describe("step 5.2 — admin media review view & client", () => {
  it("renders approved square WebP + preserved RGB and blocked mismatch notice in TJ and RU", () => {
    const tjHtml = renderToStaticMarkup(<MediaView locale="tj" items={[APPROVED_ITEM, BLOCKED_ITEM]} />);
    expect(tjHtml).toContain("Тасвирҳои SKU, ҳуқуқ ва дақиқӣ");
    expect(tjHtml).toContain("512×512");
    expect(tjHtml).toContain("#c83e2b");
    expect(tjHtml).toContain("Ашёи иловагӣ дар тасвир");
    expect(tjHtml).toContain("Далели аслӣ бетағйир нигоҳ дошта мешавад.");
    expect(tjHtml).toContain("ev_FFFFFFFFFFFFFFFFFFFFFF");

    const ruHtml = renderToStaticMarkup(<MediaView locale="ru" items={[APPROVED_ITEM, BLOCKED_ITEM]} />);
    expect(ruHtml).toContain("Медиа SKU, права и точность");
    expect(ruHtml).toContain("Квадратный WebP 1:1 готов к показу");
    expect(ruHtml).toContain("Лишние аксессуары на фото");
    expect(ruHtml).toContain("Оригинальный файл сохранён без потерь.");
  });

  it("sends Idempotency-Key on bind/review and parses typed SkuMedia responses", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).endsWith("/review")) {
        expect((init?.headers as Record<string, string>)["Idempotency-Key"]).toBe("md_test_key_12345678");
        return new Response(JSON.stringify({ media: APPROVED_ITEM }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: { code: "state_conflict" } }), {
        status: 409,
        headers: { "Content-Type": "application/json" },
      });
    });

    const client = createMediaClient(fetchMock);
    expect(client.webpUrl(APPROVED_ITEM.id)).toBe(`/api/v1/owner/media/${APPROVED_ITEM.id}/webp`);

    const reviewed = await client.review(
      APPROVED_ITEM.id,
      {
        expected_revision: 1,
        rights_state: "VERIFIED_OWNED",
        accuracy_state: "APPROVED",
        accuracy_blocker: null,
        alt_tj: "Дафтари HSK сурх",
        alt_ru: "Тетрадь HSK красная",
      },
      "md_test_key_12345678",
    );
    expect(reviewed.status).toBe("APPROVED");
    expect(reviewed.preserved_rgb).toBe("#c83e2b");

    await expect(
      client.bind({ sku_id: APPROVED_ITEM.sku_id, evidence_id: APPROVED_ITEM.evidence_id }, "md_dup_key_12345678"),
    ).rejects.toThrow(ApiError);
  });
});
