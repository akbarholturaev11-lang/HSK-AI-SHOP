import type { PublicProductDetailResponse, PublicProductMediaItem, PublicProductSku } from "@hsk-ai-shop/shared";

export const photoIdentity = (photo: PublicProductMediaItem): string => photo.gallery_id ?? photo.url;

/** A photo several variants use is stored once for each of them, at its own
 * address. The page uses one address for it whatever the variant, so a photo
 * already on the phone is not loaded again. The opening variant's address wins:
 * the page came with that photo (backend/src/seo/routes.ts). */
function photoAddresses(product: PublicProductDetailResponse): Map<string, string> {
  const opening = product.skus.find((sku) => sku.sku_id === product.default_sku_id);
  const addresses = new Map<string, string>();
  for (const photo of [...(opening?.media ?? []), ...product.skus.flatMap((sku) => sku.media)]) {
    if (!addresses.has(photoIdentity(photo))) addresses.set(photoIdentity(photo), photo.url);
  }
  return addresses;
}

/** Keep the product's approved collection intact, the exact variant's photos first. */
export function productGallery(product: PublicProductDetailResponse, selected: PublicProductSku | null): PublicProductMediaItem[] {
  const addresses = photoAddresses(product);
  const unique = new Map<string, PublicProductMediaItem>();
  for (const photo of [...(selected?.media ?? []), ...product.skus.flatMap((sku) => sku.media)]) {
    const key = photoIdentity(photo);
    if (!unique.has(key)) unique.set(key, { ...photo, url: addresses.get(key) ?? photo.url });
  }
  return [...unique.values()];
}

/** The first photo of every variant: what the buyer may see next in the picker. */
export function variantPhotos(product: PublicProductDetailResponse): ReadonlySet<string> {
  const addresses = photoAddresses(product);
  return new Set(product.skus.flatMap(({ media: [photo] }) => photo ? [addresses.get(photoIdentity(photo)) ?? photo.url] : []));
}
