// Step 8.1: Profile, favorites, and saved addresses UI exports.
export {
  PROFILE_SHORTCUTS,
  resolveShortcutNavigation,
  type ProfileShortcutId,
  type ProfileShortcutSpec,
  type ShortcutNavigationResolution,
} from "./shortcuts";
export {
  C111Profile,
  type C111ProfileProps,
  type ProfileAccountSummary,
  type ProfileShortcutBadges,
} from "./C111Profile";
export {
  C121Favorites,
  type C121FavoritesProps,
  type FavoriteCardAvailability,
  type FavoriteCardItem,
  type FavoritesFilter,
} from "./C121Favorites";
export {
  C131Addresses,
  type C131AddressesProps,
  type LocalityOption,
  type SavedAddressCard,
} from "./C131Addresses";
export {
  C132AddressForm,
  type AddressFormValues,
  type C132AddressFormProps,
} from "./C132AddressForm";
