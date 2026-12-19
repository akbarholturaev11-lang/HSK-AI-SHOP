// Step 6.3: Pure search control semantics (S04.01b, S04.02b, S04.02c).
// - Clear (X) removes ONLY query text, preserving mode, filters, and screen.
// - Switching source mode (LakLak <-> China) preserves query and filters.
// - Error and filter-empty are strictly distinct from verified no-match.
import type { PublicSearchResponse } from "@hsk-ai-shop/shared";
import {
  defaultSearchFilters,
  type BlockState,
  type SearchContext,
  type SearchFilters,
  type SearchMode,
} from "../../ui";

export type SearchFetchStatus = "idle" | "loading" | "refreshing" | "ready" | "error";

export function clearSearchQueryOnly(ctx: SearchContext): SearchContext {
  return {
    ...ctx,
    query: "",
  };
}

export function switchSearchMode(ctx: SearchContext, mode: SearchMode): SearchContext {
  return {
    ...ctx,
    mode,
  };
}

export function resetSearchFilters(ctx: SearchContext): SearchContext {
  return {
    ...ctx,
    filters: defaultSearchFilters(),
  };
}

export function hasActiveSearchFilters(filters: SearchFilters): boolean {
  return (
    filters.category !== null ||
    filters.minPriceTjs !== null ||
    filters.maxPriceTjs !== null ||
    filters.inStockOnly
  );
}

// Guarantees that a failed request or filter-only empty result NEVER renders
// as a verified no-match (S04.01b, S04.02c).
export function resolveSearchBlockState(
  status: SearchFetchStatus,
  response: PublicSearchResponse | null,
): BlockState {
  if (status === "loading") return "loading";
  if (status === "refreshing") return "refreshing";
  if (status === "error") return "error";
  if (response === null) return "empty";
  if (response.outcome === "filter_empty") return "filter_empty";
  if (response.outcome === "no_match") return "no_match";
  if (response.items.length === 0) return "empty";
  return "ready";
}
