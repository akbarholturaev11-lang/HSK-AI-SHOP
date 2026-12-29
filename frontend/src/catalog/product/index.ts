// Step 6.4: C03.1 / C03.2 / C04.1 Product detail exports.
export { createProductDetailClient, type ProductDetailClient } from "./api";
export { GalleryModal, type GalleryModalProps } from "./GalleryModal";
export { getProductDetailCopy, ProductDetailView, type ProductDetailViewProps } from "./ProductDetailView";
export {
  attributeLabel,
  buildSingleSkuOrderIntent,
  canContinueChinaOrder,
  clampQuantity,
  closeGallery,
  closeVariantSheet,
  collectAttributeOptions,
  collectPackOptions,
  createInitialProductState,
  findExactSku,
  getSelectedOffer,
  getSelectedSku,
  isAttributeOptionValid,
  isPackOptionValid,
  MAX_SINGLE_SKU_QTY,
  openGallery,
  openVariantSheet,
  selectAttribute,
  selectChannel,
  selectPackQty,
  setQuantity,
  verifiedLaklakUrl,
  type ProductSelectionState,
  type SingleSkuOrderIntent,
} from "./state";
export { getVariantSheetCopy, VariantSheet, type VariantSheetProps } from "./VariantSheet";
