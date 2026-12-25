"use client";

import { useState } from "react";
import Image from "next/image";
import type { PublicProductFamily } from "@clothing-brand/shared";
import { PHOTO_TILE_WIDTH, PhotoTileBody } from "@/components/storefront/photo-tile";
import { ProductFamilyPicker } from "@/components/storefront/product-family-picker";
import { resolveImageUrl } from "@/lib/image-url";
import { landingPagePath } from "@/lib/landing";
import { banglaLabel, bn } from "@/lib/landing-content";
import { familyTiles } from "@/lib/product-family";
import { pixelFunnel } from "@/lib/pixels";
import { cn, isPaleColor } from "@/lib/utils";
import { colorHex, colorImage, useLandingSelection } from "./landing-selection";

/** Where the colour choice sits on a page that shows it under the photos; the order form's "change" scrolls back here. */
export const LANDING_COLORS_ID = "lp-colors";

/** The type's colour word when it is Bangla, otherwise "কালার" — the same rule as the order form. */
const landingColorLabel = (label: string | null | undefined) => banglaLabel(label, "কালার");

/** Whether this page has a colour (or a family of colour products) to choose at all. */
export function useHasColorChoice(families: PublicProductFamily[] = []): boolean {
  const { product, options } = useLandingSelection();
  return options.showColors || families.some((f) => familyTiles(f, product.id) !== null);
}

/**
 * The colour choice. Every colour with its own photo → photo tiles (the shopper picks the jacket they can see); otherwise
 * labelled chips with a dot of the colour (a bare circle says nothing about its name). A product family — each colour its
 * own product — shows its tiles here too, each opening that colour's landing page.
 *
 * `placement="photos"` is the strip right under the gallery: a tap changes the big photo in view, where the shopper is
 * looking. `placement="form"` is the same choice inside the order form or its popup, on pages without a gallery.
 */
export function LandingColorPicker({ families = [], placement }: { families?: PublicProductFamily[]; placement: "photos" | "form" }) {
  const { product, options, size, color, setColor, sellable } = useLandingSelection();
  const label = landingColorLabel(options.colorLabel);
  // A page that opens with a colour chosen needs no heading over its photos on a phone: the ring and the bold name say
  // which one it is, and the line saved brings the price onto the first screen. Decided once, so nothing jumps on a tap.
  const [openedChosen] = useState(color !== null);
  const familyShown = families.filter((f) => familyTiles(f, product.id) !== null);
  // A family product usually has one colour of its own: the family tiles are the choice then.
  const ownColors = options.showColors && !(familyShown.length > 0 && options.colors.length <= 1);
  if (!ownColors && familyShown.length === 0) return null;

  const photos = options.colors.map((c) => colorImage(product, c));
  const byPhoto = photos.length > 1 && photos.every(Boolean);
  // Five or six colours share one row on a phone, so none hides past the edge; more than that swipe.
  const oneRow = photos.length === 5 || photos.length === 6;
  function pick(c: string) {
    setColor(c);
    pixelFunnel("SelectColor", product.id, { color: c });
  }

  return (
    <div id={placement === "photos" ? LANDING_COLORS_ID : undefined} className={cn("scroll-mt-24 space-y-5", placement === "photos" && "px-4 pt-4 lg:px-0")} data-testid={`landing-colors-${placement}`}>
      {familyShown.map((family) => (
        <ProductFamilyPicker key={family.id} family={family} currentProductId={product.id} hrefFor={(slug) => landingPagePath(slug)} title={label} tick={false} />
      ))}
      {ownColors && (
        // min-w-0: a fieldset is min-content wide by default, which would let the photo strip widen the page.
        <fieldset className="min-w-0">
          <legend className={cn("mb-2.5 flex w-full items-baseline gap-2 text-sm", placement === "photos" && byPhoto && openedChosen && "max-sm:sr-only")}>
            <span className="font-semibold text-fg">{label}</span>
            {color ? (
              <span className="text-fg-muted" lang="en">
                {color}
              </span>
            ) : (
              <span className="text-fg-muted">{bn(options.colors.length)}টি থেকে বেছে নিন</span>
            )}
          </legend>
          {byPhoto ? (
            <div
              className={cn(
                oneRow
                  ? cn("grid max-w-[34rem] gap-2 py-1 sm:gap-3", photos.length === 5 ? "grid-cols-5" : "grid-cols-6")
                  : "-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 pt-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden",
              )}
              data-testid="landing-color-photos"
            >
              {options.colors.map((c, i) => {
                const ok = sellable(size, c);
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => pick(c)}
                    disabled={!ok}
                    aria-pressed={color === c}
                    aria-label={ok ? c : `${c}, স্টকে নেই`}
                    className={cn(oneRow ? "min-w-0 self-start text-center" : cn(PHOTO_TILE_WIDTH, "text-left"), "transition-transform duration-base active:scale-[0.97]", !ok && "cursor-not-allowed")}
                  >
                    <PhotoTileBody imageUrl={photos[i]!.url} label={c} selected={color === c} unavailable={!ok} tick={false} />
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {options.colors.map((c, i) => {
                const ok = sellable(size, c);
                const selected = color === c;
                const hex = colorHex(product, c);
                const photo = photos[i];
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => pick(c)}
                    disabled={!ok}
                    aria-pressed={selected}
                    aria-label={ok ? c : `${c}, স্টকে নেই`}
                    className={cn(
                      "flex min-h-11 items-center gap-2 rounded-[var(--chip-radius)] border px-3.5 text-sm font-medium transition-[border-color,background-color,color] duration-base ease-smooth active:scale-[0.97]",
                      selected ? "border-ink-900 bg-surface text-fg ring-1 ring-ink-900" : ok ? "border-line bg-surface text-fg hover:border-ink-900" : "cursor-not-allowed border-dashed border-line text-fg-muted",
                    )}
                  >
                    {photo ? (
                      <span className="relative h-6 w-6 shrink-0 overflow-hidden rounded-full bg-surface-muted" aria-hidden="true">
                        <Image src={resolveImageUrl(photo.url)} alt="" fill sizes="24px" className="object-cover" />
                      </span>
                    ) : hex ? (
                      <span className={cn("h-5 w-5 shrink-0 rounded-full", isPaleColor(hex) && "ring-1 ring-inset ring-line-strong", !ok && "opacity-40")} style={{ backgroundColor: hex }} aria-hidden="true" />
                    ) : null}
                    <span className={cn(!ok && "line-through")} lang="en">
                      {c}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </fieldset>
      )}
    </div>
  );
}

/** Inside the order form when the colour was chosen under the photos: what is chosen, and a way back to change it. */
export function LandingChosenColor() {
  const { product, options, color } = useLandingSelection();
  if (!options.showColors || options.colors.length <= 1) return null;
  const label = landingColorLabel(options.colorLabel);
  const photo = color ? colorImage(product, color) : null;
  const hex = color ? colorHex(product, color) : null;
  function goBack() {
    document.getElementById(LANDING_COLORS_ID)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  return (
    <div className="flex items-center justify-between gap-3" data-testid="landing-chosen-color">
      <div className="flex min-w-0 items-center gap-3">
        {photo ? (
          <span className="relative h-12 w-10 shrink-0 overflow-hidden rounded-md bg-surface-muted">
            <Image src={resolveImageUrl(photo.url)} alt="" fill sizes="40px" className="[object-fit:var(--product-photo-fit)]" />
          </span>
        ) : hex ? (
          <span className={cn("h-6 w-6 shrink-0 rounded-full", isPaleColor(hex) && "ring-1 ring-inset ring-line-strong")} style={{ backgroundColor: hex }} aria-hidden="true" />
        ) : null}
        <p className="min-w-0 text-sm">
          <span className="font-semibold text-fg">{label}</span>{" "}
          {color ? (
            <span className="text-fg-muted" lang="en">
              {color}
            </span>
          ) : (
            <span className="text-fg-muted">এখনো বাছা হয়নি</span>
          )}
        </p>
      </div>
      <button type="button" onClick={goBack} className="inline-flex min-h-11 shrink-0 items-center text-sm font-medium text-fg underline underline-offset-4">
        {color ? "বদলান" : "বেছে নিন"}
      </button>
    </div>
  );
}
