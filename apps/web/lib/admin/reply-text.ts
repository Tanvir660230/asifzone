import { formatVariantLabel, isAvailable, type CallerOrderSummary, type Product, type ProductVariant } from "@clothing-brand/shared";
import { formatPrice } from "@/lib/format";
import { statusOf } from "@/lib/status";
import { productDisplayPrice } from "@/lib/pricing-display";

/** What the Inbox puts in a reply about a product or an order, and how it shows stock to staff. */

type StockedProduct = Pick<Product, "trackInventory" | "markedSoldOut"> & { variants: Array<Pick<ProductVariant, "size" | "sizeLabel" | "color" | "stock" | "sellable" | "markedSoldOut">> };

const canSell = (p: StockedProduct, v: StockedProduct["variants"][number]) => !p.markedSoldOut && !v.markedSoldOut && isAvailable(p.trackInventory, v.sellable ?? v.stock);

/** For staff: "M 5 · L 0", or only the names where the store doesn't count stock. */
export function stockLine(p: StockedProduct): string {
  if (p.markedSoldOut) return "Shown as sold out";
  const parts = p.variants.map((v) => {
    const label = formatVariantLabel(v.sizeLabel ?? v.size, v.color);
    const count = !canSell(p, v) ? "0" : p.trackInventory ? String(v.sellable ?? v.stock) : "";
    return [label, count].filter(Boolean).join(" ");
  });
  const list = parts.filter(Boolean).join(" · ");
  if (p.trackInventory) return p.variants.length === 1 && /^\d+$/.test(list) ? `${list} in stock` : list;
  return list ? `Always in stock: ${list}` : "Always in stock";
}

/** Name, today's price, the sizes that can be bought, and the page on the store. */
export function productReply(p: StockedProduct & Pick<Product, "name" | "slug" | "pricing" | "basePrice" | "compareAtPrice">, origin: string): string {
  const price = formatPrice(productDisplayPrice(p).price);
  const varies = p.pricing ? p.pricing.to > p.pricing.from : false;
  const open = p.variants.filter((v) => canSell(p, v));
  const sizes = [...new Set(open.map((v) => formatVariantLabel(v.sizeLabel ?? v.size, null)).filter(Boolean))];
  return [
    `${p.name}: ${varies ? "from " : ""}${price}`,
    open.length === 0 ? "Sold out now" : sizes.length > 0 ? `Size: ${sizes.join(", ")}` : null,
    `${origin}/product/${p.slug}`,
  ].filter(Boolean).join("\n");
}

/** The order's number, where it is, and the courier's own tracking page when it has one. */
export function orderReply(o: Pick<CallerOrderSummary, "orderNumber" | "status" | "courierTrackingLink">): string {
  // The customer reads this: the built-in words, not a name staff gave the status (docs/STATUS_NAMES.md).
  const { short, label } = statusOf("order", o.status);
  const where = short ?? label;
  return [`Order ${o.orderNumber}: ${where}`, o.courierTrackingLink].filter(Boolean).join("\n");
}

/** Adds `text` under what is already typed. */
export const addToReply = (typed: string, text: string) => (typed.trim() ? `${typed.trimEnd()}\n\n${text}` : text);
