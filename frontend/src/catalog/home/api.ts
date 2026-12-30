// Step 6.2: Public C01.1 Home catalog API client (worldwide public read).
import { errorEnvelopeSchema, publicHomeResponseSchema, type PublicHomeResponse } from "@hsk-ai-shop/shared";
import { ApiError } from "../../admin/access/api";
import { takeFirstData } from "../first-data";

export interface HomeClient {
  fetchHome(params?: { category?: string | null; surface?: "shop" | "parent" }): Promise<PublicHomeResponse>;
}

const homeUrl = (qs: URLSearchParams) => qs.size > 0 ? `/api/v1/catalog/home?${qs.toString()}` : "/api/v1/catalog/home";

/** The shelf the page brought along, ready for the very first drawing. */
export function takeFirstHome(category: string | null): PublicHomeResponse | undefined {
  const first = publicHomeResponseSchema.safeParse(takeFirstData(homeUrl(new URLSearchParams({ ...(category ? { category } : {}), surface: "shop", view: "gallery" }))));
  return first.success ? first.data : undefined;
}

export function createHomeClient(deps: { fetch: typeof fetch }): HomeClient {
  return {
    async fetchHome(params = {}): Promise<PublicHomeResponse> {
      const qs = new URLSearchParams();
      if (params.category) qs.set("category", params.category);
      if (params.surface) qs.set("surface", params.surface);
      if (params.surface !== "parent") qs.set("view", "gallery");
      const url = homeUrl(qs);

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
