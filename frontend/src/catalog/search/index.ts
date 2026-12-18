// Step 6.3: C02.1-C02.3 Search exports.
export { createSearchClient, type SearchClient, type SearchQueryParams } from "./api";
export { FilterSheet, getFilterCopy, type FilterSheetProps } from "./FilterSheet";
export { SearchView, type SearchViewProps } from "./SearchView";
export {
  clearSearchQueryOnly,
  hasActiveSearchFilters,
  resetSearchFilters,
  resolveSearchBlockState,
  switchSearchMode,
  type SearchFetchStatus,
} from "./state";
