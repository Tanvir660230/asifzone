"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck } from "lucide-react";
import { getProductReviews } from "@/lib/api/reviews";
import { pickHighlight } from "@/lib/review-highlight";
import { bn } from "@/lib/landing-content";
import { ReviewPhotoStrip } from "@/components/storefront/review-photos";
import { StarRating } from "@/components/storefront/star-rating";

const PAGE_SIZE = 6;
/** Shown before "more": enough to trust, short enough that the questions and the footer stay a thumb away. */
const FIRST_SHOWN = 3;
/** The same tone as the star beside the product's name, so every rating on the page reads as one. */
const STAR_FILL = "fill-sale-500 text-sale-500";

/** The page's reviews, newest first. The highlight above the form and the list below ask for the same first page, so the
 * browser fetches it once. */
function useLandingReviews(productId: string, count = PAGE_SIZE) {
  return useQuery({ queryKey: ["landing-reviews", productId, count], queryFn: () => getProductReviews(productId, 1, count), staleTime: 5 * 60_000 });
}

/**
 * One real customer's words right above the order form: trust at the moment of deciding, which is where a Cash on Delivery
 * shopper hesitates. Only a written review of four stars or more; nothing at all otherwise (never a made-up quote).
 */
export function LandingReviewHighlight({ productId }: { productId: string }) {
  const { data } = useLandingReviews(productId);
  const review = data ? pickHighlight(data.items) : null;
  if (!data || !review) return null;
  return (
    <figure className="mt-5 rounded-xl border border-line bg-surface p-4" lang="bn" data-testid="landing-review-highlight">
      <div className="flex items-center justify-between gap-3">
        <StarRating value={review.rating} fill={STAR_FILL} />
        <a href="#reviews" className="ui-hit text-sm font-medium text-fg underline underline-offset-4">
          সব রিভিউ ({bn(data.breakdown.count)})
        </a>
      </div>
      <blockquote className="mt-2 line-clamp-4 text-base leading-relaxed text-fg">“{review.body.trim()}”</blockquote>
      <figcaption className="mt-2 flex flex-wrap items-center gap-x-2 text-sm text-fg-muted">
        <span className="font-medium text-fg">{review.customerName}</span>
        {review.isVerifiedPurchase && <VerifiedBuyer />}
      </figcaption>
    </figure>
  );
}

function VerifiedBuyer() {
  return (
    <span className="inline-flex items-center gap-1 text-success-700">
      <BadgeCheck size={14} aria-hidden="true" />
      যাচাই করা ক্রেতা
    </span>
  );
}

/** A review's age in Bangla, filled in once in the browser (the server's clock is not the visitor's: React #418). */
function ReviewAge({ iso }: { iso: string }) {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
    const months = Math.floor(days / 30);
    setLabel(days <= 0 ? "আজ" : days === 1 ? "গতকাল" : days < 30 ? `${bn(days)} দিন আগে` : months < 12 ? `${bn(months)} মাস আগে` : `${bn(Math.floor(months / 12))} বছর আগে`);
  }, [iso]);
  return (
    <time dateTime={iso} className="shrink-0 text-xs text-fg-muted">
      {label}
    </time>
  );
}

/**
 * The customers' reviews on an ad landing page, in Bangla (one language per page): the average, then each review with its
 * stars, a "verified buyer" mark, photos and the buyer's name. Read-only — writing a review needs an account, which is
 * the website's (English) job, not an ad page's. Renders nothing until there is something to show.
 */
export function LandingReviews({ productId, anchor = true }: { productId: string; /** false when a surrounding band already is #reviews */ anchor?: boolean }) {
  const [shown, setShown] = useState(FIRST_SHOWN);
  const { data, isError } = useLandingReviews(productId, Math.max(PAGE_SIZE, shown));
  if (isError || !data || data.breakdown.count === 0) return null;
  const { average, count: total } = data.breakdown;

  return (
    <section id={anchor ? "reviews" : undefined} className="scroll-mt-16" aria-labelledby="lp-reviews-title" lang="bn" data-testid="landing-reviews">
      <h2 id="lp-reviews-title" className="text-xl font-bold text-fg sm:text-2xl">
        কাস্টমারদের মতামত
      </h2>
      <div className="mt-3 flex items-center gap-3">
        <span className="text-3xl font-bold tabular-nums text-fg">{bn(average.toFixed(1))}</span>
        <span>
          <StarRating value={average} size={18} fill={STAR_FILL} />
          <span className="mt-0.5 block text-sm text-fg-muted">{bn(total)}টি রিভিউ</span>
        </span>
      </div>

      <ul className="mt-4 divide-y divide-line rounded-xl border border-line bg-surface">
        {data.items.slice(0, shown).map((r) => (
          <li key={r.id} className="p-4">
            <div className="flex items-center justify-between gap-3">
              <StarRating value={r.rating} fill={STAR_FILL} />
              <ReviewAge iso={r.createdAt} />
            </div>
            {r.title && <p className="mt-2 text-base font-semibold text-fg">{r.title}</p>}
            <p className="mt-1 text-base leading-relaxed text-fg">{r.body}</p>
            <ReviewPhotoStrip images={r.images ?? []} author={r.customerName} />
            <p className="mt-2 flex flex-wrap items-center gap-x-2 text-sm text-fg-muted">
              <span className="font-medium text-fg">{r.customerName}</span>
              {r.isVerifiedPurchase && <VerifiedBuyer />}
            </p>
          </li>
        ))}
      </ul>

      {data.total > shown && (
        <button
          type="button"
          onClick={() => setShown((c) => c + PAGE_SIZE)}
          className="mt-4 flex h-12 w-full items-center justify-center rounded-[var(--control-radius)] border border-line bg-surface text-sm font-semibold text-fg"
        >
          আরও রিভিউ দেখুন
        </button>
      )}
    </section>
  );
}
