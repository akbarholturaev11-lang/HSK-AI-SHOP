// Step 6.4: Public C03.1 product detail API client.
import {
  errorEnvelopeSchema,
  publicProductDetailResponseSchema,
  type PublicProductDetailResponse,
} from "@hsk-ai-shop/shared";
import { ApiError } from "../../admin/access/api";
import { takeFirstData } from "../first-data";

interface ProductReadOptions { fresh?: boolean; signal?: AbortSignal }
export interface ProductDetailClient {
  fetchProduct(slug: string, surface?: "shop" | "parent", options?: ProductReadOptions): Promise<PublicProductDetailResponse>;
}

export function createProductDetailClient(deps: { fetch: typeof fetch }): ProductDetailClient {
  return {
    async fetchProduct(slug, surface, options) {
      const qs = new URLSearchParams();
      if (surface) qs.set("surface", surface);
      if (surface !== "parent") qs.set("view", "gallery");
      const url = `/api/v1/catalog/products/${encodeURIComponent(slug)}?${qs.toString()}`;

      const first = options?.fresh ? undefined : publicProductDetailResponseSchema.safeParse(takeFirstData(url));
      if (first?.success) return first.data;

      let response: Response;
      try {
        response = await deps.fetch(url, {
          method: "GET",
          ...(options?.fresh ? { cache: "no-store" as const } : {}),
          ...(options?.signal ? { signal: options.signal } : {}),
          headers: { Accept: "application/json" },
        });
      } catch {
        throw new ApiError("network", 0);
      }

      let raw: unknown;
      try {
        raw = await response.json();
      } catch {
        throw new ApiError("internal_error", response.status);
      }

      if (!response.ok) {
        const parsedErr = errorEnvelopeSchema.safeParse(raw);
        throw new ApiError(parsedErr.success ? parsedErr.data.error.code : "internal_error", response.status);
      }

      const parsed = publicProductDetailResponseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ApiError("internal_error", response.status);
      }
      return parsed.data;
    },
  };
}
