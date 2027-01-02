"use client";

import { useEffect, useRef, type KeyboardEvent } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { HScrollShadow } from "@/components/ui/h-scroll-shadow";
import { useNavBadges } from "@/hooks/use-nav-access";
import type { sectionBarFor } from "@/lib/admin/navigation";
import { transitions } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

type SectionBarModel = NonNullable<ReturnType<typeof sectionBarFor>>;

/**
 * The current module's pages, pinned under the toolbar (the scope bar of a Mac app / App Store Connect's section tabs):
 * Products › All products · Categories · Variant options · Import / export · Catalog setup. One click between a module's
 * pages from anywhere in it, instead of a trip back to the sidebar's hover flyout.
 *
 * The shell renders it while the sidebar isn't listing those pages itself — always under a collapsed rail, below `lg`
 * when the sidebar is expanded (`compact`). Pages pin their own sticky bars at `top-chrome`, which accounts for it.
 * The shell resolves `bar` (sectionBarFor) so the same answer drives this and the `top-chrome` offset. Deeper tab sets (Catalog setup's ten pages) stay in the page as ModuleTabs.
 */
export function SectionBar({ bar, mode }: { bar: SectionBarModel | null; mode: "always" | "compact" }) {
  const badges = useNavBadges();
  const scrollRef = useRef<HTMLElement>(null);

  // Keep the current page's tab in view on narrow screens, where the row scrolls.
  const activeHref = bar?.activeHref;
  // The badges (Calls 20) arrive after the first paint and widen the tabs before the current one, which pushed it back off
  // the edge (audit 2026-12-24): it is brought back whenever a tab changes size, until the person scrolls the row.
  useEffect(() => {
    const row = scrollRef.current?.querySelector<HTMLElement>("a")?.parentElement;
    if (!row) return;
    let touched = false;
    const bring = () => {
      const el = row.querySelector<HTMLElement>('[aria-current="page"]');
      if (touched || !el || row.scrollWidth <= row.clientWidth) return;
      const left = el.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
      if (left < row.scrollLeft || left + el.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = Math.max(0, left - 16);
    };
    bring();
    const onTouch = () => {
      touched = true;
    };
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(bring);
    for (const child of Array.from(row.children)) resize?.observe(child);
    row.addEventListener("pointerdown", onTouch, { passive: true });
    row.addEventListener("wheel", onTouch, { passive: true });
    return () => {
      resize?.disconnect();
      row.removeEventListener("pointerdown", onTouch);
      row.removeEventListener("wheel", onTouch);
    };
  }, [activeHref]);

  if (!bar) return null;

  // Arrow keys move between the tabs, as in a toolbar.
  function onKeyDown(event: KeyboardEvent<HTMLAnchorElement>) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "Home" && event.key !== "End") return;
    const links = Array.from(scrollRef.current?.querySelectorAll<HTMLAnchorElement>("a") ?? []);
    const index = links.indexOf(event.currentTarget);
    const next =
      event.key === "Home" ? 0 : event.key === "End" ? links.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + links.length) % links.length;
    event.preventDefault();
    links[next]?.focus();
  }

  return (
    <nav ref={scrollRef} aria-label={`${bar.module.label} pages`} className={cn("border-t border-accent/[0.05] print:hidden", mode === "compact" && "lg:hidden")}>
      {/* The tab row itself is the scroller HScrollShadow watches, so a fade shows when tabs run past the edge. */}
      <HScrollShadow edgeFrom="from-surface" className="flex h-section-bar items-stretch gap-1 overflow-x-auto px-2 [scrollbar-width:none] sm:px-page-compact lg:px-page [&::-webkit-scrollbar]:hidden">
          {bar.tabs.map(({ node, href }) => {
            const active = href === bar.activeHref;
            const badge = node.badge ? badges[node.badge] : 0;
            return (
              <Link
                key={node.id}
                href={href}
                aria-current={active ? "page" : undefined}
                onKeyDown={onKeyDown}
                className={cn(
                  "group relative flex shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 text-sm outline-none transition-colors duration-fast ease-smooth",
                  active ? "font-semibold text-fg" : "font-medium text-fg-muted hover:text-fg",
                )}
              >
                {/* The hover / focus wash sits inside the bar's height, the selection line on its bottom edge. */}
                <span className="pointer-events-none absolute inset-x-0 inset-y-2 rounded-lg transition-colors duration-fast ease-smooth group-hover:bg-accent/[0.045] group-focus-visible:ring-2 group-focus-visible:ring-accent/60" aria-hidden />
                <span className="relative"><UiText>{node.label}</UiText></span>
                {badge > 0 && (
                  <span className="relative rounded-full bg-accent/[0.07] px-1.5 text-xs font-semibold tabular-nums text-fg-muted" aria-label={`${badge} waiting`}>
                    {badge > 99 ? "99+" : badge}
                  </span>
                )}
                {active && (
                  <motion.span
                    layoutId={`section-bar-${bar.module.id}`}
                    transition={transitions.spring}
                    className="absolute inset-x-2.5 bottom-0 h-[2px] rounded-full bg-accent"
                    aria-hidden
                  />
                )}
              </Link>
            );
          })}
      </HScrollShadow>
    </nav>
  );
}
