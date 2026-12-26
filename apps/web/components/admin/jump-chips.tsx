"use client";

import { useEffect, useRef, useState } from "react";
import { navTabClass } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export interface JumpSection {
  /** The id of the section's element on the page. */
  id: string;
  label: string;
  /** How many rows the section holds, shown beside the label. */
  count?: number;
}

/**
 * A long page's way to jump (ERP audit 2026-12-26 §6: Account mapping was eleven phone screens with no way to reach the
 * ninth section but scrolling). One chip per section, pinned under the page's top bars; a tap brings the section up, and
 * the chip of the section being read is marked as you scroll. One row that swipes sideways, so it costs a single line.
 * Give each section the `ui-jump-section` class so its heading lands below the pinned row.
 */
export function JumpChips({ sections, "aria-label": ariaLabel, className }: { sections: readonly JumpSection[]; "aria-label": string; className?: string }) {
  const [active, setActive] = useState<string | undefined>(sections[0]?.id);
  // A tap decides the marked chip until the scroll it started has settled; the observer would flicker through the
  // sections passed on the way.
  const tappedAt = useRef(0);
  const rowRef = useRef<HTMLElement>(null);
  const ids = sections.map((s) => s.id).join("|");

  useEffect(() => {
    const targets = ids.split("|").map((id) => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
    if (!targets.length || typeof IntersectionObserver === "undefined") return;
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }
        if (Date.now() - tappedAt.current < 900) return;
        const first = targets.find((el) => visible.has(el.id));
        if (first) setActive(first.id);
      },
      // The band just under the pinned bars: the section crossing it is the one being read.
      { rootMargin: "-25% 0px -60% 0px" },
    );
    for (const el of targets) observer.observe(el);
    return () => observer.disconnect();
  }, [ids]);

  // Keep the marked chip on screen in its own row, without moving the page.
  useEffect(() => {
    const row = rowRef.current;
    const chip = row?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!row || !chip) return;
    const left = chip.offsetLeft - 16;
    const right = chip.offsetLeft + chip.offsetWidth + 16;
    if (left < row.scrollLeft) row.scrollLeft = left;
    else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth;
  }, [active]);

  if (sections.length < 2) return null;
  return (
    <nav
      ref={rowRef}
      aria-label={ariaLabel}
      data-chip-row
      className={cn(
        "sticky top-chrome z-10 -mx-4 flex gap-1 overflow-x-auto border-b border-line-subtle bg-canvas px-4 py-2 [scrollbar-width:none] sm:-mx-page sm:px-page [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      {sections.map((section) => (
        // A link, not a button: it still jumps inside a form that is switched off for a read-only viewer.
        <a
          key={section.id}
          href={`#${section.id}`}
          aria-current={active === section.id ? "true" : undefined}
          onClick={(e) => {
            e.preventDefault();
            tappedAt.current = Date.now();
            setActive(section.id);
            document.getElementById(section.id)?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
          }}
          className={navTabClass(active === section.id)}
        >
          {section.label}
          {section.count !== undefined && <span className="tabular-nums text-fg-subtle">{section.count}</span>}
        </a>
      ))}
    </nav>
  );
}
