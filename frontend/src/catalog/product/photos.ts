import type { PublicProductDetailResponse, PublicProductMediaItem, PublicProductSku } from "@hsk-ai-shop/shared";

export const photoIdentity = (photo: PublicProductMediaItem): string => photo.gallery_id ?? photo.url;

/** Keep the product's approved collection intact, the exact variant's photos first. */
export function productGallery(product: PublicProductDetailResponse, selected: PublicProductSku | null): PublicProductMediaItem[] {
  const unique = new Map<string, PublicProductMediaItem>();
  for (const photo of [...(selected?.media ?? []), ...product.skus.flatMap((sku) => sku.media)]) {
    const key = photoIdentity(photo);
    if (!unique.has(key)) unique.set(key, photo);
  }
  return [...unique.values()];
}
