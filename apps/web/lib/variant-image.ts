import { pickGalleryImages, type Product, type ProductImage, type ProductVariant } from "@clothing-brand/shared";

/** What an order line needs from the product: server-resolved prices, whether stock is counted, and its photos. */
export type BuyableProduct = Pick<Product, "pricing" | "basePrice" | "compareAtPrice" | "trackInventory"> & Partial<Pick<Product, "images" | "variants">>;

type Photo = Pick<ProductImage, "id" | "url" | "sortOrder">;
type Option = Pick<ProductVariant, "size" | "color" | "imageId" | "images">;

/** The photo of the chosen size or colour — the one the product page's gallery shows first for it — else `fallback`. */
export function variantImageUrl(product: { images?: Photo[]; variants?: Option[] }, variant: Option | undefined, fallback: string | null): string | null {
  if (!variant || !product.images?.length || !product.variants?.length) return fallback;
  return pickGalleryImages(product.images, product.variants, { size: variant.size, color: variant.color })[0]?.url ?? fallback;
}
