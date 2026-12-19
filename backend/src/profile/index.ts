// Step 8.1: Owner-scoped profile, favorites, and saved addresses module.
export {
  listFavorites,
  removeFavorite,
  saveFavorite,
  type FavoriteAvailability,
  type FavoriteProductItem,
  type FavoriteRow,
  type FavoriteSourceFilter,
  type ListFavoritesResult,
  type SaveFavoriteResult,
} from "./favorites";

export {
  captureAcceptedOrderAddressSnapshot,
  createSavedAddress,
  deleteSavedAddress,
  getAcceptedOrderAddressSnapshot,
  getProfilePreferences,
  getSavedAddress,
  listLocalities,
  listSavedAddresses,
  maskPhoneForPreview,
  setDefaultAddress,
  setDefaultLocality,
  updateSavedAddress,
  type AcceptedOrderAddressSnapshot,
  type DefaultEditOutcome,
  type DeliveryLocality,
  type ProfilePreferences,
  type SaveAddressInput,
  type SavedAddress,
  type UpdateAddressInput,
} from "./addresses";
