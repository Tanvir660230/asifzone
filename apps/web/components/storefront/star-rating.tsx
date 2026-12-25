"use client";

import { useId, useState } from "react";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { starFillWidth } from "@/lib/star-fill";

interface StarRatingProps {
  value: number;
  size?: number;
  className?: string;
  /** The filled stars' colour classes (a landing page matches them to its own rating star). */
  fill?: string;
}

/** The lucide star (same shape as the `Star` icon the picker below uses), in its 24-unit box. */
const STAR_POINTS = "12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2";

/**
 * Read-only stars with fractional fill (3.4 shows 3 stars and 40% of the fourth), so an average rating isn't rounded.
 * One svg: the star is drawn once and placed five times, grey underneath and gold on top, the gold cut off at the
 * rating. It used to be ten separate icons a rating; a listing card carries one, so a home page of 20 cards sent 200
 * star icons (~73 KB of HTML). Same size, 2px gap and colours as before.
 */
export function StarRating({ value, size = 14, className, fill = "fill-brass-400 text-brass-400" }: StarRatingProps) {
  const id = `star${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const gap = 48 / size; // 2px in the star's 24-unit box
  const step = 24 + gap;
  const width = 4 * step + 24;
  const stars = [0, 1, 2, 3, 4].map((i) => <use key={i} href={`#${id}`} x={i * step} />);
  return (
    <div className={cn("flex items-center gap-0.5", className)} role="img" aria-label={`${value.toFixed(1)} out of 5 stars`}>
      <svg
        width={5 * size + 8}
        height={size}
        viewBox={`0 0 ${width} 24`}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <polygon id={id} points={STAR_POINTS} />
        </defs>
        <g className="text-ink-200">{stars}</g>
        <svg width={starFillWidth(value, step)} height={24} overflow="hidden">
          <g className={fill}>{stars}</g>
        </svg>
      </svg>
    </div>
  );
}

interface StarRatingInputProps {
  value: number;
  onChange: (value: number) => void;
  size?: number;
}

/** Interactive star picker for the "write a review" form — hover preview + click to set. */
export function StarRatingInput({ value, onChange, size = 24 }: StarRatingInputProps) {
  const [hovered, setHovered] = useState(0);
  const display = hovered || value;

  return (
    <div className="flex items-center gap-1" onMouseLeave={() => setHovered(0)}>
      {Array.from({ length: 5 }, (_, i) => {
        const star = i + 1;
        return (
          <button
            key={star}
            type="button"
            onClick={() => onChange(star)}
            onMouseEnter={() => setHovered(star)}
            aria-label={`Rate ${star} out of 5`}
            className="transition-transform duration-150 ease-smooth hover:scale-110"
          >
            <Star size={size} className={star <= display ? "fill-brass-400 text-brass-400" : "text-ink-200"} />
          </button>
        );
      })}
    </div>
  );
}
