import type { PublicProductDetailResponse, PublicProductMediaItem, PublicProductSku } from "@hsk-ai-shop/shared";

export const photoIdentity = (photo: PublicProductMediaItem): string => photo.gallery_id ?? photo.url;

/** Keep the product's approved collection intact. Focus the exact variant's
 * photo first without presenting another SKU's photo as the selected item. */
export function productGallery(product: PublicProductDetailResponse, selected: PublicProductSku | null): {
  media: PublicProductMediaItem[];
  otherVariant: (photo: PublicProductMediaItem) => boolean;
} {
  const exact = new Set(selected?.media.map(photoIdentity) ?? []);
  const unique = new Map<string, PublicProductMediaItem>();
  for (const photo of [...(selected?.media ?? []), ...product.skus.flatMap((sku) => sku.media)]) {
    const key = photoIdentity(photo);
    if (!unique.has(key)) unique.set(key, photo);
  }
  return {
    media: [...unique.values()],
    otherVariant: (photo) => selected !== null && !exact.has(photoIdentity(photo)),
  };
}
