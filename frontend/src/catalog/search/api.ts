// Step 6.3: Public C02.1-C02.3 Search API client.
import {
  errorEnvelopeSchema,
  publicSearchResponseSchema,
  type CatalogChannel,
  type PublicSearchResponse,
  type PublicSearchSort,
} from "@hsk-ai-shop/shared";
import { ApiError } from "../../admin/access/api";

export interface SearchQueryParams {
  query: string;
  /** The source the buyer picked. Left out, the server answers from LakLak, or from China when only China has it. */
  mode?: CatalogChannel | undefined;
  category?: string | null;
  minPriceTjs?: number | null;
  maxPriceTjs?: number | null;
  inStockOnly?: boolean;
  sort?: PublicSearchSort;
}

export interface SearchClient {
  search(params: SearchQueryParams): Promise<PublicSearchResponse>;
}

export function createSearchClient(deps: { fetch: typeof fetch }): SearchClient {
  return {
    async search(params: SearchQueryParams): Promise<PublicSearchResponse> {
      const qs = new URLSearchParams();
      if (params.query.trim() !== "") qs.set("q", params.query.trim());
      if (params.mode) qs.set("mode", params.mode);
      if (params.category) qs.set("category", params.category);
      if (params.minPriceTjs !== undefined && params.minPriceTjs !== null) {
        qs.set("min_price_tjs", String(params.minPriceTjs));
      }
      if (params.maxPriceTjs !== undefined && params.maxPriceTjs !== null) {
        qs.set("max_price_tjs", String(params.maxPriceTjs));
      }
      if (params.inStockOnly) qs.set("in_stock_only", "true");
      if (params.sort && params.sort !== "relevance") qs.set("sort", params.sort);

      qs.set("view", "gallery");
      const url = `/api/v1/catalog/search?${qs.toString()}`;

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

      const parsed = publicSearchResponseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ApiError("internal_error", response.status);
      }
      return parsed.data;
    },
  };
}
