import Link from "next/link";
import type { PublicProductFamily } from "@clothing-brand/shared";
import { BUY } from "@/lib/buy-copy";
import { familyTiles } from "@/lib/product-family";
import { storeLayout } from "@/lib/theme-layout";
import { cn } from "@/lib/utils";
import { PHOTO_TILE_WIDTH, PhotoTileBody } from "./photo-tile";
import { ScrollCurrentIntoView } from "./scroll-current-into-view";

/**
 * A product family on the product page (docs/VARIANT_GROUPS_AND_LANDING_PAGES.md §3): the family's name, then one photo
 * tile per member on sale — the current product chosen, every other one a link to its own product page. A sold-out
 * member stays (struck through), so the shopper sees the whole series. A family with nothing else to show draws nothing.
 */
export function ProductFamilyPicker({
  family,
  currentProductId,
  hrefFor,
  title,
  tick = true,
}: {
  family: PublicProductFamily;
  currentProductId: string;
  hrefFor?: (slug: string) => string;
  /** The heading instead of the family's own name (a Bangla landing page says "কালার", never the English name). */
  title?: string;
  /** The tick on the current tile (PhotoTileBody); landing pages leave the photo clear. */
  tick?: boolean;
}) {
  const tiles = familyTiles(family, currentProductId, hrefFor);
  if (!tiles) return null;
  // Tahafi: five or six colours share one row on a phone, all in view (as on the ad landing pages), instead of a strip
  // that cut the fifth and hid the sixth. The photos are small there, so the ring and the bold name mark the choice.
  const oneRow = storeLayout() === "tahafi" && (tiles.length === 5 || tiles.length === 6);
  const headingId = `family-${family.id}`;
  return (
    <section aria-labelledby={headingId} data-testid="product-family">
      <h2 id={headingId} className="mb-2.5 text-xs ui-caps text-ink-500">
        {title ?? family.name}
      </h2>
      <ScrollCurrentIntoView className={cn("-mx-4 flex overflow-x-auto px-4 pb-1 pt-0.5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:gap-2.5 sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden", oneRow ? "gap-2" : "gap-2.5")}>
        {tiles.map((t) => {
          const body = <PhotoTileBody imageUrl={t.imageUrl} label={t.label} selected={t.current} unavailable={t.unavailable} unavailableText={BUY.familySoldOut} tick={tick && !oneRow} />;
          return (
            <li key={t.productId} className={oneRow ? "min-w-0 flex-1 text-center sm:w-20 sm:flex-none" : PHOTO_TILE_WIDTH}>
              {t.href ? (
                // scroll={false}: switching to a sibling keeps the shopper where they are, as switching a colour would.
                <Link href={t.href} scroll={false} className="block rounded-lg transition-transform duration-base active:scale-[0.97]" data-testid="family-tile">
                  {body}
                </Link>
              ) : (
                <span aria-current="page" className="block">
                  {body}
                </span>
              )}
            </li>
          );
        })}
      </ScrollCurrentIntoView>
    </section>
  );
}
