// Step 6.2: Public C01.1 Home catalog API client (worldwide public read).
import { errorEnvelopeSchema, publicHomeResponseSchema, type PublicHomeResponse } from "@hsk-ai-shop/shared";
import { ApiError } from "../../admin/access/api";

export interface HomeClient {
  fetchHome(params?: { category?: string | null; surface?: "shop" | "parent" }): Promise<PublicHomeResponse>;
}

export function createHomeClient(deps: { fetch: typeof fetch }): HomeClient {
  return {
    async fetchHome(params = {}): Promise<PublicHomeResponse> {
      const qs = new URLSearchParams();
      if (params.category) qs.set("category", params.category);
      if (params.surface) qs.set("surface", params.surface);
      const url = qs.size > 0 ? `/api/v1/catalog/home?${qs.toString()}` : "/api/v1/catalog/home";

      let response: Response;
      try {
        response = await deps.fetch(url, {
          method: "GET",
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

      const parsed = publicHomeResponseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ApiError("internal_error", response.status);
      }
      return parsed.data;
    },
  };
}
