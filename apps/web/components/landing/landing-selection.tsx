"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { isAvailable, type Product, type ProductImage } from "@clothing-brand/shared";
import { useVariantOptions, type VariantOptions } from "@/components/storefront/variant-option-pickers";

interface LandingSelection {
  product: Product;
  options: VariantOptions;
  size: string | null;
  color: string | null;
  setSize: (size: string | null) => void;
  setColor: (color: string | null) => void;
  /** Some variant matching this (size, colour) can be bought now — null means "any". */
  sellable: (size: string | null, color: string | null) => boolean;
  quantity: number;
  setQuantity: (quantity: number) => void;
  /** The order total as the server quoted it (with delivery), once the form has one — the sticky bar shows it. */
  quotedTotal: number | null;
  setQuotedTotal: (total: number | null) => void;
}

const Ctx = createContext<LandingSelection | null>(null);

/** A colour's own first photo (a variant of that colour with photos of its own), or null when it has none. */
export function colorImage(product: Product, color: string): ProductImage | null {
  const v = product.variants.find((x) => x.color === color && (x.imageId || x.images?.length));
  const id = v?.imageId ?? v?.images?.[0]?.imageId;
  return product.images.find((i) => i.id === id) ?? null;
}

/** A colour's swatch colour (#hex) as the admin set it on its variants, or null. */
export function colorHex(product: Product, color: string): string | null {
  return product.variants.find((v) => v.color === color && v.colorHex)?.colorHex ?? null;
}

/**
 * The colour and size the shopper has chosen on a landing page, shared by every part that shows or changes it: the
 * gallery (follows the colour), the colour showcase (sets it), and the order form (sets and submits it). The page's own
 * defaults win when they are still on sale; otherwise a choice is made only when there is just one sellable option.
 */
export function LandingSelectionProvider({
  product,
  defaultColor,
  defaultSize,
  children,
}: {
  product: Product;
  defaultColor?: string | null;
  defaultSize?: string | null;
  children: ReactNode;
}) {
  const options = useVariantOptions(product.variants, product.resolved?.variantDimensions);
  const sellable = (s: string | null, c: string | null) =>
    product.variants.some((v) => (s === null || v.size === s) && (c === null || v.color === c) && isAvailable(product.trackInventory, v.stock));
  // Only one option can actually be bought: it is chosen already, there is nothing to decide.
  const onlySellable = (values: string[], test: (v: string) => boolean) => {
    const ok = values.filter(test);
    return ok.length === 1 ? ok[0]! : null;
  };
  const pageColor = defaultColor && options.colors.includes(defaultColor) && sellable(null, defaultColor) ? defaultColor : null;
  const pageSize = defaultSize && options.sizes.includes(defaultSize) && sellable(defaultSize, pageColor) ? defaultSize : null;

  const [size, setSize] = useState<string | null>(pageSize ?? options.defaultSize ?? (options.showSizes ? onlySellable(options.sizes, (s) => sellable(s, null)) : null));
  const [color, setColor] = useState<string | null>(pageColor ?? options.defaultColor ?? (options.showColors ? onlySellable(options.colors, (c) => sellable(null, c)) : null));

  const [quantity, setQuantity] = useState(1);
  const [quotedTotal, setQuotedTotal] = useState<number | null>(null);

  return (
    <Ctx.Provider value={{ product, options, size, color, setSize, setColor, sellable, quantity, setQuantity, quotedTotal, setQuotedTotal }}>{children}</Ctx.Provider>
  );
}

export function useLandingSelection(): LandingSelection {
  const value = useContext(Ctx);
  if (!value) throw new Error("useLandingSelection needs a LandingSelectionProvider");
  return value;
}
