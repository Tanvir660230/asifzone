"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Banknote, RotateCcw, Truck } from "lucide-react";
import { NO_SIZE_VALUE, pickGalleryImages, variantShipsFree, type PolicyHighlightKind, type Product, type ProductVariant, type PublicProductFamily } from "@clothing-brand/shared";
import { ProductGallery } from "@/components/storefront/product-gallery";
import { ProductFamilyPicker } from "@/components/storefront/product-family-picker";
import { StarRating } from "@/components/storefront/star-rating";
import { VariantSelector } from "@/components/storefront/variant-selector";
import type { PickerIntent } from "@/components/storefront/variant-picker-dialog";
import { UrgencySignals } from "@/components/storefront/urgency-signals";
import { AdminSalesBadge } from "@/components/storefront/admin-sales-badge";
import { CountdownTimer } from "@/components/storefront/countdown-timer";
import { ProductAccordion } from "@/components/storefront/product-accordion";
import { StickyAddToCart } from "@/components/storefront/sticky-add-to-cart";
import { DeliveryEstimate } from "@/components/storefront/delivery-estimate";
import { ShareButton } from "@/components/storefront/share-button";
import { WhatsAppOrderButton } from "@/components/storefront/whatsapp-order-button";
import { InfoCard } from "@/components/storefront/presets/tahafi/info-card";
import { storeLayout } from "@/lib/theme-layout";
import { cn } from "@/lib/utils";
import { Money } from "@/components/ui/money";
import { percentOffLabel, variantDisplayPrice } from "@/lib/pricing-display";
import { BUY } from "@/lib/buy-copy";
import type { SpecAccordionItem } from "@/lib/product-specs";

const POLICY_ICON: Record<PolicyHighlightKind, typeof Truck> = { delivery: Truck, returns: RotateCcw, cashOnDelivery: Banknote };

interface ProductShowcaseProps {
  product: Product;
  urgencySignals: React.ComponentProps<typeof UrgencySignals>["signals"];
  /** The accordion rows, already sanitized by the caller: on the server for the live page (ProductPageView), in the
   * browser for the admin wizard's live preview (isomorphic-dompurify's browser build) — see buildAccordionItems. */
  accordionItems: SpecAccordionItem[];
  /** Whether the size-guide link is switched on for this product's page sections. */
  showSizeGuideLink: boolean;
  /** The store's own policy lines (@clothing-brand/shared policyHighlights) — none when it states none. */
  policyLines?: { kind: PolicyHighlightKind; label: string }[];
  /** How to get it: the store's delivery fees and its WhatsApp link (null = no active WhatsApp link). Absent in the admin
   * wizard's preview, which then shows the dates alone. */
  orderHelp?: { fees: { insideDhaka: string; elsewhere: string }; whatsappUrl: string | null };
  /** The store's name: a product whose brand is the store itself doesn't repeat it above its title. */
  storeName?: string;
  /** The product families this product is in (only members on sale), shown as photo tiles above the options. */
  families?: PublicProductFamily[];
}

/** Owns the one piece of state that needs to be shared between the gallery and the variant
 * selector — which image is currently "in focus" — since they live in separate, non-adjacent
 * parts of the two-column layout and neither can see the other's props directly. */
function sameImageIds(a: { id: string }[], b: { id: string }[]): boolean {
  return a.length === b.length && a.every((img, i) => img.id === b[i]!.id);
}

export function ProductShowcase({ product, urgencySignals, accordionItems, showSizeGuideLink, policyLines = [], orderHelp, storeName, families = [] }: ProductShowcaseProps) {
  // The store's own name above every one of its products says nothing the header logo doesn't; another brand's name does.
  const brand = product.brand && product.brand.trim().toLowerCase() !== storeName?.trim().toLowerCase() ? product.brand : null;
  const [selection, setSelection] = useState<{ size: string | null; color: string | null }>({ size: null, color: null });
  const [selectedVariant, setSelectedVariant] = useState<ProductVariant | undefined>(undefined);
  const [showStickyBar, setShowStickyBar] = useState(false);
  // The sticky bar's Add to Cart / Buy Now with no choice yet opens the same options popup as the inline buttons.
  const [pickerRequest, setPickerRequest] = useState<{ intent: PickerIntent; nonce: number } | null>(null);
  // Spec groups, size guide and variant dimensions arrive resolved from the product's type template.
  const resolved = product.resolved;
  const buttonsRef = useRef<HTMLDivElement>(null);

  function handleRequireSelection(intent: PickerIntent) {
    setPickerRequest({ intent, nonce: Date.now() });
  }

  // The mobile sticky bar shows whenever the inline Add to Cart/Buy Now row is off screen — still below the fold on
  // first load, or scrolled past — so the way to buy is always one tap away, and never twice on screen at once. The
  // name and price sit above the photo's fold line on a phone, so the bar no longer covers what the shopper is reading.
  useEffect(() => {
    const target = buttonsRef.current?.querySelector("[data-inline-actions]") ?? buttonsRef.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry) setShowStickyBar(!entry.isIntersecting);
      },
      { rootMargin: "0px 0px -1px 0px" },
    );
    observer.observe(target);
    // The buy buttons sitting in the screen's bottom band, under the tab bar or dock (a phone opening the page, the
    // buttons near the fold): the bar steps aside so it never covers them (<html data-buy-under-dock>, globals.css).
    // Once they are clear of the band it comes back; once they are scrolled past, the sticky buy bar takes its place.
    // Measured on scroll (one frame at a time), not by an observer: an observer only reports crossings, and the buttons
    // can enter the band straight from below the screen without crossing anything it watches.
    const root = document.documentElement;
    const BAND = 104; // the tab bar / dock and the space under it, in px
    let frame = 0;
    const update = () => {
      frame = 0;
      const r = target.getBoundingClientRect();
      const under = r.top < window.innerHeight && r.bottom > window.innerHeight - BAND;
      if (under) root.dataset.buyUnderDock = "";
      else delete root.dataset.buyUnderDock;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) cancelAnimationFrame(frame);
      delete root.dataset.buyUnderDock;
    };
  }, []);

  // What the shopper is looking at follows their choice: the selected colour's own images (then the shared ones),
  // or the whole gallery until they pick / when no variant of that colour has images of its own.
  const pickedImages = useMemo(() => pickGalleryImages(product.images, product.variants, selection), [product.images, product.variants, selection]);
  // Picking a size usually leaves the photos as they were: keep the same list then, so the (memoised) gallery doesn't
  // render again on every tap. Tapping a size on a phone was ~110 ms of script on a throttled CPU (INP p75 360 ms live).
  const lastGallery = useRef(pickedImages);
  const galleryImages = sameImageIds(lastGallery.current, pickedImages) ? lastGallery.current : pickedImages;
  useEffect(() => {
    lastGallery.current = galleryImages;
  }, [galleryImages]);

  // The price shown is the SERVER-resolved price of the chosen variant (or the product's "from" price before a choice):
  // the canonical pricing engine already applied the variant's own price and any live flash sale — exactly what the
  // cart and checkout will charge. Formatting only here.
  const shown = variantDisplayPrice(product, selectedVariant?.id);

  // The options named in a WhatsApp order: whatever the shopper has chosen so far, labelled as the pickers label them.
  const dimensionLabel = (field: "size" | "color", fallback: string) => resolved?.variantDimensions.find((d) => d.targetField === field)?.label ?? fallback;
  // Free delivery can be per variant (the 12ml ships free, the 6ml doesn't): follow the choice once there is one; before
  // that, name the variants that ship free unless all of them do.
  const shipsFree = (v: ProductVariant) => variantShipsFree(product.freeDelivery, v.freeDelivery);
  const freeVariants = product.variants.filter(shipsFree);
  const allShipFree = product.variants.length > 0 && freeVariants.length === product.variants.length;
  const showFreeDelivery = selectedVariant ? shipsFree(selectedVariant) : freeVariants.length > 0;
  // Named by what tells the variants apart: "L/22.5", not "L/22.5 White" when every variant is white.
  const sizesDiffer = new Set(product.variants.map((v) => v.size)).size > 1;
  const colorsDiffer = new Set(product.variants.map((v) => v.color)).size > 1;
  const freeOn = !selectedVariant && !allShipFree
    ? freeVariants
        .map((v) => [sizesDiffer && v.size !== NO_SIZE_VALUE ? v.size : null, colorsDiffer ? v.color || null : null].filter(Boolean).join(" "))
        .filter(Boolean)
        .join(", ")
    : "";

  const whatsappOptions = [
    ...(selection.size && selection.size !== NO_SIZE_VALUE ? [{ label: dimensionLabel("size", "Size"), value: selection.size }] : []),
    ...(selection.color ? [{ label: dimensionLabel("color", "Color"), value: selection.color }] : []),
  ];

  // The policy lines besides delivery (the delivery box gives that one).
  const otherPolicies = policyLines.filter((l) => l.kind !== "delivery");
  const tagged = storeLayout() === "tahafi";

  return (
    <div className="grid grid-cols-1 gap-5 sm:gap-8 lg:mt-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-14">
      {/* From 1024px the gallery stays in view while the details beside it scroll past. */}
      <div
        className={cn(
          "lg:sticky lg:top-[calc(var(--sticky-top)+1.5rem)] lg:self-start lg:transition-[top] lg:duration-slow lg:ease-smooth",
          // Tahafi on phones: the photograph runs edge to edge, up to the header.
          tagged && "-mx-4 -mt-6 sm:mx-0 sm:mt-0",
        )}
      >
        <ProductGallery images={galleryImages} productName={product.name} />
      </div>

      {/* Tahafi on phones: the details rise over the photograph's lower edge on a sheet with rounded top corners. */}
      <div className={cn(tagged && "relative z-10 -mx-4 -mt-12 rounded-t-[1.75rem] bg-canvas px-4 pt-6 sm:mx-0 sm:mt-0 sm:rounded-none sm:bg-transparent sm:px-0 sm:pt-0")}>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs ui-caps text-ink-400">
              {/* The price tier is presentation a theme may hide (--product-tier-display); the brand always shows. */}
              <span className="[display:var(--product-tier-display)]">
                {product.brandTier}
                {brand ? " · " : ""}
              </span>
              {brand ?? ""}
            </p>
            <h1 className="ui-product-title mt-1 text-ink-900">{product.name}</h1>
          </div>
          <ShareButton title={product.name} />
        </div>
        {product.reviewCount > 0 && (
          <a href="#reviews" className="mt-2 flex items-center gap-2 text-sm text-ink-500 hover:text-brass-600">
            <StarRating value={product.avgRating} />
            <span>
              {product.avgRating.toFixed(1)} ({product.reviewCount} review{product.reviewCount === 1 ? "" : "s"})
            </span>
          </a>
        )}
        <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 sm:mt-4">
          <span className={shown.flash ? "text-2xl font-bold tabular-nums text-ink-900" : "text-2xl font-semibold tabular-nums text-ink-900"} data-testid="product-price">
            <Money value={shown.price} />
          </span>
          {shown.was !== null && Number(shown.was) > Number(shown.price) && (
            <>
              <span className="text-base text-fg-muted line-through" data-testid="product-compare-price"><Money value={shown.was} /></span>
              {/* The same server-resolved comparison the card badge shows; no price is computed here. */}
              <span className="rounded-full bg-sale-50 px-2.5 py-0.5 text-xs font-semibold text-sale-600">{BUY.percentOff(percentOffLabel(shown.price, shown.was)!)}</span>
            </>
          )}
        </div>
        {product.shortDescription && (
          // What it is and what it's made of, in one line right under the price — the facts a shopper decides on before
          // the options (2026-11-25 review: "Bonded outer · soft sherpa lining" answers "why this price?").
          <p className="mt-2 line-clamp-2 max-w-prose text-sm leading-relaxed text-fg-muted" data-testid="product-summary">
            {product.shortDescription.split(/\r?\n/)[0]}
          </p>
        )}
        {shown.flash && (
          <p className="mt-1 text-xs ui-caps text-sale-600">
            Flash sale ends in <CountdownTimer endsAt={shown.flash.endsAt} className="font-medium" />
          </p>
        )}

        {showFreeDelivery && (
          // Informational only: the product ships free; the checkout's server quote decides the fee for the whole bag (one
          // normal-delivery item means the usual fee applies — docs/ORDER_ADJUSTMENTS.md §2).
          // One line of text beside the icon: on a phone it wraps as a sentence inside a soft box, not as two broken
          // columns inside a pill.
          <p className="mt-3 flex items-start gap-2 rounded-xl border border-success-200 bg-success-50 px-3 py-2 text-sm text-success-700 sm:inline-flex sm:items-center sm:rounded-full sm:py-1" data-testid="product-free-delivery">
            <Truck size={15} aria-hidden="true" className="mt-0.5 shrink-0 sm:mt-0" />
            <span>
              <span className="font-medium">{freeOn ? BUY.freeDeliveryOn(freeOn) : BUY.freeDelivery}</span>
            </span>
          </p>
        )}

        {/* Tahafi: the choices come first on a phone's screen; "Selling fast" waits below them. */}
        {!tagged && <UrgencySignals signals={urgencySignals} />}
        <AdminSalesBadge productId={product.id} />

        {families.length > 0 && (
          <div className={cn("space-y-5 sm:mt-8", tagged ? "mt-5" : "mt-6")}>
            {families.map((family) => (
              <ProductFamilyPicker key={family.id} family={family} currentProductId={product.id} />
            ))}
          </div>
        )}

        <div className={families.length > 0 ? "mt-5" : "mt-6 sm:mt-8"} ref={buttonsRef}>
          <VariantSelector
            variants={product.variants}
            productId={product.id}
            productSlug={product.slug}
            productName={product.name}
            imageUrl={product.images[0]?.url ?? null}
            product={product}
            lowStockThreshold={product.lowStockThreshold}
            restockDate={product.restockDate}
            variantDimensions={resolved?.variantDimensions}
            sizeGuide={resolved?.sizeGuide.chart ?? undefined}
            showSizeGuide={showSizeGuideLink && (resolved?.sizeGuide.show ?? false)}
            onVariantChange={setSelectedVariant}
            onSelectionChange={setSelection}
            pickerRequest={pickerRequest}
            colourShownElsewhere={families.length > 0}
            reassurance={policyLines.find((l) => l.kind === "cashOnDelivery")?.label}
          />
          {tagged && <UrgencySignals signals={urgencySignals} />}
        </div>

        {orderHelp?.whatsappUrl && (
          <div className={tagged ? "mt-1" : "mt-3"}>
            <WhatsAppOrderButton whatsappUrl={orderHelp.whatsappUrl} productName={product.name} options={whatsappOptions} look={tagged ? "link" : "button"} />
          </div>
        )}

        {tagged ? (
          // Tahafi: the delivery dates and the store's promises on one white card, each promise on a tinted icon tile.
          <InfoCard className="mt-6">
            <DeliveryEstimate bare fees={orderHelp?.fees} freeDelivery={selectedVariant ? shipsFree(selectedVariant) : allShipFree} />
            {otherPolicies.length > 0 && (
              <ul className="mt-4 space-y-2.5 border-t border-line-subtle pt-4 text-[0.9375rem] text-fg">
                {otherPolicies.map(({ kind, label }) => {
                  const Icon = POLICY_ICON[kind];
                  return (
                    <li key={kind} className="flex items-center gap-3">
                      <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[0.625rem] bg-sale-50 text-sale-600">
                        <Icon size={17} />
                      </span>
                      {label}
                    </li>
                  );
                })}
              </ul>
            )}
          </InfoCard>
        ) : (
          <>
            <div className="mt-8">
              <DeliveryEstimate fees={orderHelp?.fees} freeDelivery={selectedVariant ? shipsFree(selectedVariant) : allShipFree} />
            </div>

            {/* The delivery box above already gives the delivery time and fee, so the delivery policy line would say it again. */}
            {otherPolicies.length > 0 && (
              <ul className="mt-6 space-y-3">
                {otherPolicies.map(({ kind, label }) => {
                  const Icon = POLICY_ICON[kind];
                  return (
                    <li key={kind} className="flex items-center gap-3 text-sm text-ink-600">
                      <Icon size={18} className="shrink-0 text-ink-900" aria-hidden="true" />
                      {label}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}

        <ProductAccordion items={accordionItems} />
      </div>

      <StickyAddToCart
        visible={showStickyBar}
        selectedVariant={selectedVariant}
        productId={product.id}
        productSlug={product.slug}
        productName={product.name}
        imageUrl={product.images[0]?.url ?? null}
        product={product}
        onRequireSelection={handleRequireSelection}
      />
    </div>
  );
}
