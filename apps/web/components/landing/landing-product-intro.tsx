import { MessageCircle, Phone, PlayCircle, Star } from "lucide-react";
import { storePolicy, type Product, type StoreSettings } from "@clothing-brand/shared";
import { formatPriceWhole } from "@/lib/format";
import { bn, landingPromises } from "@/lib/landing-content";
import { cn } from "@/lib/utils";
import { LandingLivePrice } from "./campaign-client";
import { LandingReviewHighlight } from "./landing-reviews";

/**
 * What sits between the photos and the order form on every landing page, in the order a Cash on Delivery shopper decides:
 * the name and rating, the price of what they chose, the store's three promises, then one real customer's words. The
 * automatic page and a campaign page's product section both draw this, so the two can't drift apart.
 */
export function LandingProductIntro({
  product,
  settings,
  heading = "font-display",
  nameTag = "h1",
  showRating = true,
  showShortDescription = false,
  showPromises = true,
  videoHref = null,
}: {
  product: Product;
  settings: StoreSettings;
  /** The page's heading font class. */
  heading?: string;
  /** h2 when a hero above already holds the page's h1. */
  nameTag?: "h1" | "h2";
  showRating?: boolean;
  showShortDescription?: boolean;
  showPromises?: boolean;
  /** The page's video section, when it has one: a link under the price jumps to it ("ভিডিওতে দেখুন"). */
  videoHref?: string | null;
}) {
  const Name = nameTag;
  const rated = showRating && product.reviewCount > 0;
  return (
    <>
      <Name className={cn(heading, "text-2xl font-semibold leading-tight text-fg sm:text-3xl")} lang="en">
        {product.name}
      </Name>
      {rated && (
        <a href="#reviews" className="mt-1.5 inline-flex items-center gap-1.5 text-sm text-fg-muted sm:mt-2">
          <Star size={16} className="fill-current text-sale-500" aria-hidden="true" />
          <span className="font-semibold text-fg">{bn(product.avgRating.toFixed(1))}</span>
          <span className="underline decoration-line-strong underline-offset-4">{bn(product.reviewCount)}টি রিভিউ</span>
        </a>
      )}
      <LandingLivePrice />
      {videoHref && (
        <a
          href={videoHref}
          className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface px-4 text-sm font-semibold text-fg transition-colors duration-base ease-smooth hover:border-fg"
          data-testid="landing-video-link"
        >
          <PlayCircle size={18} aria-hidden="true" />
          ভিডিওতে দেখুন
        </a>
      )}
      {showShortDescription && product.shortDescription && (
        <p className="mt-3 max-w-prose text-base leading-relaxed text-fg-muted" lang="en">
          {product.shortDescription}
        </p>
      )}
      {showPromises && (
        <ul className="mt-5 grid grid-cols-3 divide-x divide-line rounded-xl border border-line bg-surface" aria-label="আমাদের প্রতিশ্রুতি">
          {landingPromises(settings, storePolicy(settings), (v) => formatPriceWhole(v, settings.currency)).map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex flex-col items-center gap-1 px-2 py-3 text-center">
              <Icon size={20} className="text-fg" aria-hidden="true" />
              <span className="text-balance text-xs font-semibold leading-tight text-fg sm:text-sm">{title}</span>
              <span className="ui-fine-print text-balance leading-tight text-fg-muted sm:text-xs">{text}</span>
            </li>
          ))}
        </ul>
      )}
      {product.reviewCount > 0 && <LandingReviewHighlight productId={product.id} />}
    </>
  );
}

/** Order by phone or WhatsApp instead of the form — under the form on every landing page. */
export function LandingContactButtons({ tel, whatsapp }: { tel: string | null; whatsapp: string | null }) {
  if (!tel && !whatsapp) return null;
  const button = "flex h-12 items-center justify-center gap-2 rounded-[var(--control-radius)] border border-line bg-surface text-sm font-semibold text-fg";
  return (
    <div className="mt-6 border-t border-line pt-5">
      <p className="mb-3 text-center text-sm text-fg-muted">ফর্ম পূরণ করতে অসুবিধা? আমরাই অর্ডার লিখে নেব।</p>
      <div className={cn("grid gap-2", tel && whatsapp && "grid-cols-2")}>
      {tel && (
        <a href={tel} className={button}>
          <Phone size={16} aria-hidden="true" />
          ফোন করুন
        </a>
      )}
      {whatsapp && (
        <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={button}>
          <MessageCircle size={16} aria-hidden="true" />
          <span lang="en">WhatsApp</span>
        </a>
      )}
      </div>
    </div>
  );
}
