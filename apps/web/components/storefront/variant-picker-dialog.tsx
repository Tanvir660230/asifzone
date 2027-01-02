"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { X } from "lucide-react";
import { isAvailable, maxSellableQuantity, type ProductVariant, type SizeGuideData, type VariantDimension } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useSheetDrag } from "@/hooks/use-sheet-drag";
import { Money } from "@/components/ui/money";
import { resolveImageUrl } from "@/lib/image-url";
import { variantDisplayPrice } from "@/lib/pricing-display";
import { BUY } from "@/lib/buy-copy";
import { variantImageUrl, type BuyableProduct } from "@/lib/variant-image";
import { SizeFinder } from "./size-finder";
import { SizeGuideModal } from "./size-guide-modal";
import { StockBadge, VariantOptionPickers, missingSelectionText, stockLine, useVariantOptions } from "./variant-option-pickers";

export type PickerIntent = "cart" | "buy";

interface VariantPickerDialogProps {
  open: boolean;
  /** What the shopper pressed — the confirm button does the same thing. */
  intent: PickerIntent;
  onClose: () => void;
  /** Called with the chosen, buyable variant and quantity; the caller performs the action. */
  onConfirm: (variant: ProductVariant, quantity: number) => void;
  variants: ProductVariant[];
  product: BuyableProduct;
  lowStockThreshold: number;
  productName: string;
  imageUrl: string | null;
  variantDimensions?: VariantDimension[];
  /** Whatever the shopper already picked on the page — the popup starts from it. */
  initialSize?: string | null;
  initialColor?: string | null;
  initialQuantity?: number;
  /** The product's size chart. With a fit profile on it, "find my size" is offered right under the sizes: a shopper who
   * opened this sheet without a size is the one who doesn't know theirs, and used to have to close it to find out. */
  sizeGuide?: SizeGuideData;
  /** Whether the chart's own link is shown (the page's rule, see VariantSelector). */
  showSizeGuide?: boolean;
  /** The page already shows the colours as product photos: a single colour then needs no swatch here either. */
  colourShownElsewhere?: boolean;
  /** One line under the button — the store's own promise about paying ("Cash on Delivery available"). */
  reassurance?: string;
}

/**
 * "Choose your options" — opened when Add to Cart / Buy Now is pressed before a size/colour is chosen (PDP buttons,
 * mobile sticky bar, quick view, and a product card's quick add). A bottom sheet on phones, a centred card on larger
 * screens. Uses the same pickers and stock rule as the page, shows no stock quantities, and runs the original action
 * once a buyable variant is chosen.
 */
export function VariantPickerDialog({
  open,
  intent,
  onClose,
  onConfirm,
  variants,
  product,
  lowStockThreshold,
  productName,
  imageUrl,
  variantDimensions,
  initialSize = null,
  initialColor = null,
  initialQuantity = 1,
  sizeGuide,
  showSizeGuide = false,
  colourShownElsewhere = false,
  reassurance,
}: VariantPickerDialogProps) {
  const titleId = useId();
  const options = useVariantOptions(variants, variantDimensions, colourShownElsewhere);
  const [size, setSize] = useState<string | null>(null);
  const [color, setColor] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Start from what's already chosen each time it opens.
  useEffect(() => {
    if (!open) return;
    setSize(initialSize ?? options.defaultSize);
    setColor(initialColor ?? options.defaultColor);
    setQuantity(Math.max(1, initialQuantity));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Scroll lock that respects an overlay already open underneath (quick view): restore exactly what was there.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  // A stable close for the focus trap: callers pass inline arrows, and a new function identity would re-run the trap's
  // effect on every parent render — which re-focuses the first control and yanks keyboard focus away.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const close = useCallback(() => onCloseRef.current(), []);
  const panelRef = useFocusTrap<HTMLDivElement>({ active: open, onEscape: close, lockScroll: false });
  useSheetDrag(panelRef, close, open && mounted);

  if (!open || !mounted) return null;

  const variant = options.resolve(size, color);
  const maxQty = variant ? maxSellableQuantity(product.trackInventory, variant.stock) : 0;
  const canConfirm = Boolean(variant) && maxQty > 0;
  const price = variantDisplayPrice(product, variant?.id);
  const photo = variantImageUrl(product, variant, imageUrl);
  const stock = variant ? stockLine(product.trackInventory, variant.stock, lowStockThreshold) : null;
  const fit = sizeGuide?.fit?.enabled ? sizeGuide.fit : null;
  const sizeSellable = (s: string) => variants.some((v) => v.size === s && isAvailable(product.trackInventory, v.stock));
  const actionLabel = intent === "buy" ? BUY.buyNow : BUY.addToCart;

  function selectSize(next: string) {
    setSize(next);
    // A colour that doesn't exist (or isn't sellable) in the new size is cleared rather than left pointing nowhere.
    if (color && !variants.some((v) => v.size === next && v.color === color)) setColor(options.defaultColor);
  }

  function confirm() {
    if (!variant || maxQty === 0) return;
    onConfirm(variant, Math.min(quantity, maxQty));
  }

  return createPortal(
    <div
      className="ui-sheet-overlay fixed inset-0 z-overlay flex items-end justify-center bg-ink-950/40 backdrop-blur-sm animate-fade-in md:items-center md:p-4"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid="variant-picker"
        // Escape here must close only this popup, not an overlay underneath it (quick view listens on the document too).
        onKeyDown={(e) => {
          // A dialog opened from here (the size finder) is a React child but not inside this panel: its Escape is its own.
          if (e.key === "Escape" && e.currentTarget.contains(e.target as Node)) {
            e.stopPropagation();
            onClose();
          }
        }}
        onClick={(e) => e.stopPropagation()}
        className="ui-sheet max-h-[90vh] w-full overflow-y-auto bg-cream-50 pb-[env(safe-area-inset-bottom)] shadow-floatLg md:max-w-md md:rounded-2xl md:pb-0 md:animate-modal-in"
      >
        <span className="ui-sheet-grabber" aria-hidden />
        <div data-sheet-handle className="flex items-start gap-3 border-b border-ink-100 px-5 py-4">
          {photo && (
            <div className="relative h-16 w-14 shrink-0 overflow-hidden rounded-lg bg-ink-100">
              <Image src={resolveImageUrl(photo)} alt="" fill sizes="56px" className="object-cover" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="font-display text-base text-ink-900">
              {BUY.chooseOptions}
            </h2>
            <p className="truncate text-sm text-ink-600">{productName}</p>
            <p className="mt-0.5 text-sm font-semibold text-ink-900" data-testid="variant-picker-price">
              <Money value={price.price} />
              {price.was !== null && <span className="ml-2 text-xs font-normal text-fg-muted line-through"><Money value={price.was} /></span>}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-ink-400 transition-colors duration-150 ease-smooth hover:bg-ink-100 hover:text-ink-900"
            aria-label="Close"
          >
            <X size={20} />
          </button>
        </div>

        <div className="space-y-5 px-5 py-5">
          <VariantOptionPickers
            variants={variants}
            trackInventory={product.trackInventory}
            options={options}
            selectedSize={size}
            selectedColor={color}
            onSelectSize={selectSize}
            onSelectColor={setColor}
            instanceId="picker"
            lowStockThreshold={lowStockThreshold}
            sizeHeadingExtra={showSizeGuide ? <SizeGuideModal sizeGuide={sizeGuide} /> : undefined}
          />

          {fit && options.showSizes && !size && (
            <SizeFinder trigger="card" fit={fit} chart={sizeGuide} offered={options.sizes} sellable={sizeSellable} onSelect={selectSize} />
          )}

          <div aria-live="polite">
            {stock ? (
              <StockBadge stock={stock} testId="variant-picker-status" />
            ) : (
              <p className="text-sm text-ink-500" data-testid="variant-picker-status">
                {missingSelectionText(options, size, color)}
              </p>
            )}
          </div>

          {canConfirm && (
            <div className="flex items-center gap-3">
              <p className="shrink-0 text-xs ui-caps text-ink-500">{BUY.quantity}</p>
              <div className="flex items-center rounded-[var(--control-radius)] border border-ink-200 shadow-sm">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="flex ui-tap items-center justify-center rounded-full text-ink-700 hover:bg-ink-50 active:scale-90"
                  aria-label={BUY.decrease}
                >
                  −
                </button>
                <span className="w-10 text-center text-sm">{Math.min(quantity, maxQty)}</span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                  className="flex ui-tap items-center justify-center rounded-full text-ink-700 hover:bg-ink-50 active:scale-90"
                  aria-label={BUY.increase}
                >
                  +
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-ink-100 px-5 py-4">
          <Button type="button" variant={intent === "buy" ? "primary" : "outline"} size="lg" className="w-full" disabled={!canConfirm} onClick={confirm}>
            {actionLabel}
          </Button>
          {reassurance && <p className="mt-2.5 text-center text-xs text-fg-muted">{reassurance}</p>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
