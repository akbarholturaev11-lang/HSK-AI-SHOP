// Step 5.2. Typed API client for SKU media provenance, rights and square WebP review.
import {
  errorEnvelopeSchema,
  OPERATION_KEY_HEADER,
  skuMediaSchema,
  type BindSkuMediaRequest,
  type ReviewSkuMediaRequest,
  type SkuMedia,
} from "@hsk-ai-shop/shared";
import { ApiError } from "../access/api";

export interface MediaClient {
  list(skuId: string): Promise<SkuMedia[]>;
  bind(body: BindSkuMediaRequest, key: string): Promise<SkuMedia>;
  review(mediaId: string, body: ReviewSkuMediaRequest, key: string): Promise<SkuMedia>;
  webpUrl(mediaId: string): string;
  newKey(): string;
}

function randomKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return `md_${btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

export function createMediaClient(fetchImpl: typeof fetch = fetch): MediaClient {
  async function request<T>(path: string, init: RequestInit, parse: (raw: unknown) => T): Promise<T> {
    const res = await fetchImpl(path, { credentials: "same-origin", ...init });
    const raw: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const err = errorEnvelopeSchema.safeParse(raw);
      throw new ApiError(err.success ? err.data.error.code : "network", res.status);
    }
    return parse(raw);
  }

  return {
    newKey: randomKey,

    list(skuId: string) {
      return request(`/api/v1/owner/skus/${encodeURIComponent(skuId)}/media`, { method: "GET" }, (raw) => {
        const list = (raw as { media?: unknown }).media;
        if (!Array.isArray(list)) throw new ApiError("invalid_request", 200);
        return list.map((item) => skuMediaSchema.parse(item));
      });
    },

    bind(body: BindSkuMediaRequest, key: string) {
      return request(
        "/api/v1/owner/media",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: key },
          body: JSON.stringify(body),
        },
        (raw) => skuMediaSchema.parse((raw as { media?: unknown }).media),
      );
    },

    review(mediaId: string, body: ReviewSkuMediaRequest, key: string) {
      return request(
        `/api/v1/owner/media/${encodeURIComponent(mediaId)}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: key },
          body: JSON.stringify(body),
        },
        (raw) => skuMediaSchema.parse((raw as { media?: unknown }).media),
      );
    },

    webpUrl(mediaId: string) {
      return `/api/v1/owner/media/${encodeURIComponent(mediaId)}/webp`;
    },
  };
}
