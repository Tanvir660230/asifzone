"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

/* ─────────────────────────── SegmentedControl ───────────────────────────
   A small set of mutually exclusive options that switch a view in place (chart range, login
   method, device preview). Toggle buttons with aria-pressed; Arrow keys move between options. */

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: ReactNode;
  /** Accessible name when `label` is icon-only. */
  ariaLabel?: string;
  testId?: string;
}

interface SegmentedControlProps<T extends string | number> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  "aria-label": string;
  size?: "sm" | "md";
  className?: string;
}

export function SegmentedControl<T extends string | number>({
  options,
  value,
  onChange,
  size = "sm",
  className,
  "aria-label": ariaLabel,
}: SegmentedControlProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = (index + (e.key === "ArrowRight" ? 1 : -1) + options.length) % options.length;
    onChange(options[next]!.value);
    refs.current[next]?.focus();
  }

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn("flex w-fit max-w-full shrink-0 items-center gap-0.5 rounded-[var(--chip-radius)] border border-line-subtle bg-ink-900/[0.035] p-1", className)}
    >
      {options.map((option, index) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            aria-pressed={active}
            aria-label={option.ariaLabel}
            data-testid={option.testId}
            onClick={() => onChange(option.value)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--chip-radius)] font-semibold transition-[background-color,color,box-shadow] duration-base ease-smooth",
              size === "sm" ? "px-3.5 py-1.5 text-xs" : "px-4 py-2 text-sm",
              active ? "bg-surface text-fg shadow-float ring-1 ring-ink-900/[0.06]" : "text-fg-muted hover:text-fg",
            )}
          >
            <UiText>{option.label}</UiText>
          </button>
        );
      })}
    </div>
  );
}

/* ─────────────────────────── NavTabs ───────────────────────────
   Route-level tabs: each tab is a real link to its own page (admin sub-navigation). The active tab
   is the one whose href prefixes the current path. */

/** One capsule of a NavTabs row — also for a button drawn in the row (a "More tools" menu). */
export function navTabClass(active: boolean) {
  return cn(
    // Capsules, not an underlined row: in the Store Console the section bar above already underlines the module's
    // pages, and two identical rows of tabs read as one confused menu.
    "flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 text-[13px] transition-colors duration-fast ease-smooth lg:h-7",
    active ? "bg-ink-900/[0.08] font-semibold text-fg" : "font-medium text-fg-muted hover:bg-ink-900/[0.045] hover:text-fg",
  );
}

export interface NavTab {
  label: string;
  href: string;
}

interface NavTabsProps {
  tabs: readonly NavTab[];
  /** One non-wrapping, horizontally scrolling row — for long tab sets on narrow screens. */
  scrollable?: boolean;
  className?: string;
  "aria-label"?: string;
  /** The active tab's href when the caller knows it (the navigation manifest resolves it exactly) — otherwise the tab
   * whose href prefixes the current path is active. */
  activeHref?: string;
  /** Drawn after the last tab, in the same row (a "More tools" menu). */
  trailing?: ReactNode;
}

export function NavTabs({ tabs, scrollable = false, className, "aria-label": ariaLabel = "Section navigation", activeHref, trailing }: NavTabsProps) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);

  // A row that scrolls sideways (always on phones) brings the current tab into view, so a page deep in the row
  // (Returns › Exchanges) still shows which tab it is. Only the row moves, never the page.
  // A count badge that arrives after the first paint (Calls 20) widens the tabs before it and pushed the current one back
  // off the edge (audit 2026-12-24), so it is brought back whenever a tab changes size — until the person scrolls the
  // row themselves.
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    let touched = false;
    const bring = () => {
      const el = nav.querySelector<HTMLElement>("[aria-current=\"page\"]");
      if (touched || !el || nav.scrollWidth <= nav.clientWidth) return;
      const left = el.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft;
      if (left < nav.scrollLeft || left + el.offsetWidth > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = Math.max(0, left - 16);
    };
    bring();
    const onTouch = () => {
      touched = true;
    };
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(bring);
    for (const child of Array.from(nav.children)) resize?.observe(child);
    nav.addEventListener("pointerdown", onTouch, { passive: true });
    nav.addEventListener("wheel", onTouch, { passive: true });
    return () => {
      resize?.disconnect();
      nav.removeEventListener("pointerdown", onTouch);
      nav.removeEventListener("wheel", onTouch);
    };
  }, [activeHref, pathname]);

  return (
    <nav
      ref={navRef}
      aria-label={ariaLabel}
      data-chip-row
      // Phones keep the tabs on one line that scrolls sideways — wrapped, they stack into a second row of tabs.
      className={cn("flex gap-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", scrollable ? "overflow-x-auto" : "flex-wrap max-sm:flex-nowrap max-sm:overflow-x-auto", className)}
    >
      {tabs.map((t) => {
        const active = activeHref !== undefined ? t.href === activeHref : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={navTabClass(active)}
          >
            <UiText>{t.label}</UiText>
          </Link>
        );
      })}
      {trailing}
    </nav>
  );
}
