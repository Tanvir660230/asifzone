"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { formatHeight, isAvailable, maxSellableQuantity, recommendSize, type Product, type ProductVariant, type SizeGuideData, type VariantDimension } from "@clothing-brand/shared";
import { readFitAnswers, type FitAnswers } from "@/lib/fit-memory";
import { SizeFinder } from "./size-finder";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { trackFunnelEvent } from "@/lib/analytics";
import { useAddToCart } from "@/hooks/use-add-to-cart";
import { readSizeMemory, recordSize, suggestSize } from "@/lib/size-memory";
import { BUY } from "@/lib/buy-copy";
import { storeLayout } from "@/lib/theme-layout";
import { WishlistButton } from "./wishlist-button";
import { StockAlertButton } from "./stock-alert-button";
import { SizeGuideModal } from "./size-guide-modal";
import { StockBadge, VariantOptionPickers, missingSelectionText, stockLine, useVariantOptions } from "./variant-option-pickers";
import { VariantPickerDialog, type PickerIntent } from "./variant-picker-dialog";

interface VariantSelectorProps {
  variants: ProductVariant[];
  productId: string;
  productSlug: string;
  productName: string;
  imageUrl: string | null;
  /** Server-resolved prices + whether stock is tracked (D5: untracked = always available). */
  product: Pick<Product, "pricing" | "basePrice" | "compareAtPrice" | "trackInventory">;
  lowStockThreshold: number;
  restockDate: string | null;
  /** The type's variant dimensions (labels and which of size/colour it uses), from the product's
   * resolved view. Empty = no opinion: pickers show only when the data really offers a choice. */
  variantDimensions?: VariantDimension[];
  /** The product's saved size guide, if any. Undefined means "use the default chart". */
  sizeGuide?: SizeGuideData;
  /** Whether to offer the size guide at all — decided by the parent from the type config and the
   * product's own `enabled` flag. */
  showSizeGuide?: boolean;
  /** Called whenever the fully-selected (size + color) variant changes — this is the "cart-ready"
   * variant, used by the parent for the sticky bar. Left undefined until every choice is made. */
  onVariantChange?: (variant: ProductVariant | undefined) => void;
  /** Called whenever the image to preview should change — fires as soon as a color is picked, even
   * before a size is chosen, so a parent can sync the product gallery to that color's photo. */
  onFocusImageChange?: (imageId: string | null) => void;
  /** Called whenever the chosen size and/or colour changes (null = not chosen yet) — the parent uses it to pick the gallery. */
  onSelectionChange?: (selection: { size: string | null; color: string | null }) => void;
  /** Opens the "choose your options" popup from outside (the mobile sticky bar's Add to Cart / Buy Now). A new `nonce`
   * opens it again. */
  pickerRequest?: { intent: PickerIntent; nonce: number } | null;
  /** The page shows the colours as a product family's photo tiles: a single colour then needs no swatch here. */
  colourShownElsewhere?: boolean;
  /** The store's promise about paying, repeated under the options popup's button. */
  reassurance?: string;
}

export function VariantSelector({
  variants,
  productId,
  productSlug,
  productName,
  imageUrl,
  product,
  lowStockThreshold,
  restockDate,
  variantDimensions = [],
  sizeGuide,
  showSizeGuide = false,
  onVariantChange,
  onFocusImageChange,
  onSelectionChange,
  pickerRequest,
  colourShownElsewhere = false,
  reassurance,
}: VariantSelectorProps) {
  const options = useVariantOptions(variants, variantDimensions, colourShownElsewhere);
  const [selectedSize, setSelectedSize] = useState<string | null>(options.defaultSize);
  const [selectedColor, setSelectedColor] = useState<string | null>(options.defaultColor);
  const [quantity, setQuantity] = useState(1);
  // Add to Cart / Buy Now pressed before the choice is complete → the options popup, for that action.
  const [pickerIntent, setPickerIntent] = useState<PickerIntent | null>(null);
  // "Your usual size" (lib/size-memory): read after mount, since it lives in this browser only.
  const [suggestedSize, setSuggestedSize] = useState<string | null>(null);
  useEffect(() => {
    if (!options.showSizes || options.defaultSize) return;
    const sellable = (size: string) => variants.some((v) => v.size === size && isAvailable(product.trackInventory, v.stock));
    setSuggestedSize(suggestSize(readSizeMemory(), options.sizes, sellable));
  }, [options, variants, product.trackInventory]);
  // "Find my size": answers given on any product pick the size here too (when it is made and can be bought).
  const fit = sizeGuide?.fit?.enabled ? sizeGuide.fit : null;
  const sizeSellable = (size: string) => variants.some((v) => v.size === size && isAvailable(product.trackInventory, v.stock));
  const [fitPick, setFitPick] = useState<{ size: string; answers: FitAnswers } | null>(null);
  const [finderRequest, setFinderRequest] = useState(0);
  useEffect(() => {
    if (!fit || !options.showSizes || options.defaultSize) return;
    const answers = readFitAnswers();
    if (!answers) return;
    const r = recommendSize(fit, answers);
    if (r.status !== "ok" || !options.sizes.includes(r.size) || !sizeSellable(r.size)) return;
    setSelectedSize(r.size);
    setFitPick({ size: r.size, answers });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fit, options]);
  const pickFromFinder = (size: string) => {
    setSelectedSize(size);
    const answers = readFitAnswers();
    setFitPick(answers ? { size, answers } : null);
  };
  const remember = (variant: ProductVariant | undefined) => {
    if (options.showSizes) recordSize(variant?.size);
  };

  const selectedVariant = options.resolve(selectedSize, selectedColor);
  const { addToCart, buyNow } = useAddToCart({
    selectedVariant,
    productId,
    productSlug,
    productName,
    imageUrl,
    product,
  });

  useEffect(() => {
    onVariantChange?.(selectedVariant);
    // Fires once per distinct variant id (not per render) — the effect's own dependency array
    // already provides the dedup a funnel event needs, so a shopper toggling back and forth
    // between two variants just records each distinct pick, not a flood of duplicates.
    if (selectedVariant) trackFunnelEvent("VARIANT_SELECTED", { productId, variantId: selectedVariant.id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedVariant?.id]);

  // Previews the picked color's photo as soon as a color is chosen, without waiting for a size too —
  // any variant of that color carries the same photo, so the first one with an assigned image will do.
  const focusImageId = selectedColor ? (variants.find((v) => v.color === selectedColor && v.imageId)?.imageId ?? null) : null;
  useEffect(() => {
    onSelectionChange?.({ size: selectedSize, color: selectedColor });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSize, selectedColor]);

  useEffect(() => {
    onFocusImageChange?.(focusImageId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusImageId]);

  useEffect(() => {
    if (pickerRequest) setPickerIntent(pickerRequest.intent);
  }, [pickerRequest]);

  const maxQty = selectedVariant ? maxSellableQuantity(product.trackInventory, selectedVariant.stock) : 0;
  const stock = selectedVariant ? stockLine(product.trackInventory, selectedVariant.stock, lowStockThreshold) : null;

  // The quantity shown is capped to what this variant can sell; the action uses exactly that number (a larger quantity
  // picked on another variant must not carry over — express checkout doesn't cap it later).
  const effectiveQty = Math.max(1, Math.min(quantity, maxQty));
  const soldOut = Boolean(selectedVariant) && maxQty === 0;

  // The tahafi preset keeps the buying area to the choice and two actions: no "Please select a size" before anyone has
  // tried (Add to Cart / Buy Now without a size open the options sheet, which asks), and no quantity stepper — one
  // garment is the order; the bag changes the number. "You usually take M" still shows.
  const compact = storeLayout() === "tahafi";
  const showHint = !compact || Boolean(suggestedSize && !selectedSize);

  function handleAddToCart() {
    if (!selectedVariant) return setPickerIntent("cart");
    remember(selectedVariant);
    addToCart(effectiveQty);
  }

  function handleBuyNow() {
    if (!selectedVariant) return setPickerIntent("buy");
    remember(selectedVariant);
    buyNow(effectiveQty);
  }

  // The popup's choice becomes the page's choice too (gallery, price, sticky bar follow it), then the action runs.
  function handlePickerConfirm(variant: ProductVariant, qty: number) {
    const intent = pickerIntent;
    setSelectedSize(variant.size);
    if (options.colors.length > 0) setSelectedColor(variant.color);
    setQuantity(qty);
    setPickerIntent(null);
    remember(variant);
    if (intent === "buy") buyNow(qty, variant);
    else addToCart(qty, variant);
  }

  return (
    <div className="space-y-5">
      <VariantOptionPickers
        variants={variants}
        trackInventory={product.trackInventory}
        options={options}
        selectedSize={selectedSize}
        selectedColor={selectedColor}
        onSelectSize={setSelectedSize}
        onSelectColor={setSelectedColor}
        instanceId="inline"
        suggestedSize={suggestedSize}
        soldOutSelectable
        lowStockThreshold={lowStockThreshold}
        sizeHeadingExtra={
          fit || showSizeGuide ? (
            <span className="flex items-center gap-4">
              {fit && <SizeFinder fit={fit} chart={sizeGuide} offered={options.sizes} sellable={sizeSellable} onSelect={pickFromFinder} openRequest={finderRequest} />}
              {showSizeGuide && <SizeGuideModal sizeGuide={sizeGuide} />}
            </span>
          ) : undefined
        }
      />

      {fitPick && selectedSize === fitPick.size && (
        <p className="-mt-2 flex items-center gap-2 text-sm text-ink-600" data-testid="size-finder-picked">
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-accent" />
          <span>
            {fitPick.size} picked for you · {formatHeight(fitPick.answers.heightIn)}, {fitPick.answers.weightKg} kg{" "}
            <button type="button" onClick={() => setFinderRequest((n) => n + 1)} className="font-medium text-ink-900 underline underline-offset-2 hover:text-accent">
              Change
            </button>
          </span>
        </p>
      )}

      {(Boolean(selectedVariant && stock) || showHint) && (
      <div>
        <AnimatePresence mode="wait">
          {selectedVariant && stock ? (
            <motion.div
              key={selectedVariant.id}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
            >
              {/* Stock is shown as a state (and a meter), never a quantity. The SKU is the shop’s code, not the shopper’s. */}
              <StockBadge stock={stock} testId="variant-stock-status" />
              {maxQty === 0 && restockDate && <p className="mt-2 text-sm text-ink-500">{BUY.expectedBack(formatDate(restockDate))}</p>}
              {maxQty === 0 && <StockAlertButton variantId={selectedVariant.id} />}
            </motion.div>
          ) : (
            <motion.p
              key="missing-hint"
              aria-live="polite"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="text-sm text-ink-500"
            >
              {!compact && missingSelectionText(options, selectedSize, selectedColor)}
              {suggestedSize && !selectedSize && (
                // Its own line, led by the same dot that marks the pill, so the two read as one hint.
                <span className={compact ? "flex items-center gap-2" : "mt-1.5 flex items-center gap-2"}>
                  <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-accent" />
                  <span>
                    {BUY.usualSize}{" "}
                    <button
                      type="button"
                      onClick={() => setSelectedSize(suggestedSize)}
                      className="font-medium text-ink-900 underline underline-offset-2 hover:text-accent"
                      data-testid="usual-size"
                    >
                      {suggestedSize}
                    </button>
                  </span>
                </span>
              )}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
      )}

      <AnimatePresence>
        {selectedVariant && maxQty > 0 && !compact && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="flex items-center gap-3 overflow-hidden"
          >
            <p className="shrink-0 text-xs ui-caps text-ink-500">{BUY.quantity}</p>
            <div className="flex items-center rounded-[var(--control-radius)] border border-ink-200 shadow-sm">
              <button
                onClick={() => setQuantity(Math.max(1, effectiveQty - 1))}
                className="flex ui-tap items-center justify-center rounded-full text-ink-700 transition-all duration-150 ease-smooth hover:bg-ink-50 active:scale-90"
                aria-label={BUY.decrease}
              >
                −
              </button>
              <span className="w-10 text-center text-sm">{effectiveQty}</span>
              <button
                onClick={() => setQuantity(Math.min(maxQty, effectiveQty + 1))}
                className="flex ui-tap items-center justify-center rounded-full text-ink-700 transition-all duration-150 ease-smooth hover:bg-ink-50 active:scale-90"
                aria-label={BUY.increase}
              >
                +
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* data-inline-actions: the product page watches this row to show its sticky bar while the row is off screen. */}
      <div data-inline-actions>
        <div className="flex items-center gap-3">
          {/* min-w-0 + tighter sides below 400px: the Bangla labels fit a 320px phone beside the wishlist button. */}
          <Button variant="outline" size="lg" className="min-w-0 flex-1 px-3 min-[400px]:px-6" disabled={soldOut} onClick={handleAddToCart}>
            {BUY.addToCart}
          </Button>
          <Button variant="primary" size="lg" className="min-w-0 flex-1 px-3 min-[400px]:px-6" disabled={soldOut} onClick={handleBuyNow}>
            {BUY.buyNow}
          </Button>
          <WishlistButton productId={productId} className="h-12 w-12 shrink-0 border border-ink-200 bg-cream-50" />
        </div>
      </div>

      <VariantPickerDialog
        open={pickerIntent !== null}
        intent={pickerIntent ?? "cart"}
        onClose={() => setPickerIntent(null)}
        onConfirm={handlePickerConfirm}
        variants={variants}
        product={product}
        lowStockThreshold={lowStockThreshold}
        productName={productName}
        imageUrl={imageUrl}
        variantDimensions={variantDimensions}
        initialSize={selectedSize}
        initialColor={selectedColor}
        initialQuantity={quantity}
        sizeGuide={sizeGuide}
        showSizeGuide={showSizeGuide}
        colourShownElsewhere={colourShownElsewhere}
        reassurance={reassurance}
      />
    </div>
  );
}
