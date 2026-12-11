"use client";

import { useState } from "react";
import { Play } from "lucide-react";
import { cn } from "@/lib/utils";

/* A landing page's product video. YouTube shows only its thumbnail until the shopper taps play — the player (≈1 MB of
   script) loads then, not with the page, so an ad visitor on a slow phone gets the order form just as fast. Vimeo and
   direct files load lazily as they are. Every src comes from toVideoEmbed, so only youtube-nocookie, Vimeo and https
   video files ever reach the page (lib/security/csp.ts frame-src). */

export type LandingVideoSource =
  | { kind: "youtube"; id: string; src: string }
  | { kind: "iframe"; src: string }
  | { kind: "file"; src: string };

export function LandingVideo({ source, portrait, title }: { source: LandingVideoSource; portrait: boolean; title: string }) {
  const [playing, setPlaying] = useState(false);
  const frame = cn("relative overflow-hidden rounded-2xl bg-ink-900 shadow-float", portrait ? "mx-auto aspect-[9/16] w-full max-w-[22rem]" : "aspect-video w-full");

  if (source.kind === "file") {
    return (
      <div className={frame}>
        <video src={source.src} controls playsInline preload="metadata" className="absolute inset-0 h-full w-full object-contain" aria-label={title} />
      </div>
    );
  }

  if (source.kind === "iframe" || playing) {
    const src = source.kind === "youtube" ? `${source.src}?autoplay=1&rel=0&playsinline=1&modestbranding=1` : source.src;
    return (
      <div className={frame}>
        <iframe
          src={src}
          title={title}
          loading="lazy"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="absolute inset-0 h-full w-full border-0"
        />
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setPlaying(true)}
      className={cn(frame, "group block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2")}
      aria-label={`${title} — ভিডিও চালু করুন`}
      data-testid="landing-video-play"
    >
      {/* YouTube's own thumbnail host; next/image would proxy it through our server for no gain. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`https://i.ytimg.com/vi/${source.id}/hqdefault.jpg`} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover opacity-90 transition-opacity duration-base group-hover:opacity-100" />
      <span className="absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-accent text-accent-fg shadow-float transition-transform duration-base ease-smooth group-hover:scale-105 group-active:scale-95">
        <Play size={28} className="ml-1 fill-current" aria-hidden="true" />
      </span>
    </button>
  );
}
