"use client";

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Drawer } from "./drawer";
import { IconButton } from "./icon-button";

/** Tablets: wide enough for two columns, below the width where lists become full tables, and tall enough to be worth it
 * (a phone on its side is 768px wide too, but only some 390px tall). */
const TABLET = "(min-width: 768px) and (max-width: 1279.98px) and (min-height: 600px)";
/** The two columns need this much room; a call column or an open sidebar can take it away. */
const MIN_SPLIT_WIDTH = 680;

interface ListDetailProps {
  /** The list. Inside it, `group-data-[split]/split:` classes apply while the detail is open beside it, and the open
   * row carries `data-detail-key={openKey}` so it can be kept on screen. */
  list: ReactNode;
  /** The open record's id, or null. */
  openKey: string | null;
  onClose: () => void;
  title: string;
  /** The open record. */
  children: ReactNode;
  widthClassName?: string;
  onPrev?: () => void;
  onNext?: () => void;
  prevDisabled?: boolean;
  nextDisabled?: boolean;
  navLabel?: string;
  navItemLabel?: string;
  announcement?: string;
}

/**
 * A list and the record opened from it. On a tablet they sit side by side (Mail on an iPad): the list stays on the left
 * and can be tapped while the record is open on the right, in a column that scrolls on its own. On phones and desktops
 * the record opens in the Drawer, as before.
 */
export function ListDetail({ list, openKey, onClose, title, children, widthClassName, onPrev, onNext, prevDisabled, nextDisabled, navLabel, navItemLabel = "item", announcement }: ListDetailProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLElement>(null);
  // Null until measured: a link that opens a record straight away must not flash the drawer on a tablet.
  const [split, setSplit] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const mql = window.matchMedia(TABLET);
    const update = () => setSplit(mql.matches && root.clientWidth >= MIN_SPLIT_WIDTH);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(root);
    mql.addEventListener("change", update);
    return () => {
      observer.disconnect();
      mql.removeEventListener("change", update);
    };
  }, []);
  const beside = Boolean(split && openKey);

  // The column fills the room between where it starts and the tab bar, so its last button is always on screen — also
  // before the page title has scrolled away.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const pane = paneRef.current;
    const scroller = document.getElementById("main-content")?.parentElement;
    if (!beside || !root || !pane || !scroller) return;
    let frame = 0;
    const fit = () => {
      frame = 0;
      const pinnedAt = parseFloat(getComputedStyle(pane).top) || 0;
      const top = Math.max(pinnedAt, root.getBoundingClientRect().top - scroller.getBoundingClientRect().top);
      pane.style.height = `${Math.max(320, scroller.clientHeight - top - 12)}px`;
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(fit);
    };
    fit();
    scroller.addEventListener("scroll", queue, { passive: true });
    const observer = new ResizeObserver(queue);
    observer.observe(scroller);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      scroller.removeEventListener("scroll", queue);
    };
  }, [beside]);

  // Opening narrows the list to one column and closing widens it again: keep the record's own row on screen both ways.
  const lastKey = useRef<string | null>(null);
  useEffect(() => {
    if (!split) return;
    const key = openKey ?? lastKey.current;
    lastKey.current = openKey;
    if (!key) return;
    rootRef.current?.querySelector(`[data-detail-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: "nearest" });
    if (openKey) {
      if (paneRef.current) paneRef.current.querySelector("[data-pane-body]")?.scrollTo({ top: 0 });
      paneRef.current?.focus({ preventScroll: true });
    }
  }, [split, openKey]);

  return (
    <div
      ref={rootRef}
      data-split={beside ? "" : undefined}
      className={cn("group/split", beside && "grid grid-cols-[minmax(17.5rem,2fr)_minmax(0,3fr)] items-start gap-4")}
    >
      <div className="min-w-0">{list}</div>
      {beside && (
        <section
          ref={paneRef}
          tabIndex={-1}
          aria-label={title}
          data-testid="detail-pane"
          onKeyDown={(e) => {
            // Only keys pressed inside the column itself: a dialog opened from it closes on its own Escape.
            if (e.key === "Escape" && !e.defaultPrevented && e.currentTarget.contains(e.target as Node)) onClose();
          }}
          className="ui-card sticky top-[calc(var(--density-chrome)+var(--orders-toolbar-h,0px)+0.75rem)] mt-3 flex min-w-0 flex-col overflow-hidden p-0 outline-none"
        >
          <p className="sr-only" aria-live="polite" aria-atomic="true">
            {announcement}
          </p>
          <div className="flex shrink-0 items-center gap-1 border-b border-line-subtle py-1.5 pl-4 pr-2">
            <p className="min-w-0 flex-1 truncate text-sm tabular-nums text-fg-muted">{navLabel ?? title}</p>
            {(onPrev || onNext) && (
              <>
                <IconButton onClick={onPrev} disabled={!onPrev || prevDisabled} aria-label={`Previous ${navItemLabel}`}>
                  <ChevronUp size={18} />
                </IconButton>
                <IconButton onClick={onNext} disabled={!onNext || nextDisabled} aria-label={`Next ${navItemLabel}`}>
                  <ChevronDown size={18} />
                </IconButton>
              </>
            )}
            <IconButton onClick={onClose} aria-label="Close">
              <X size={18} />
            </IconButton>
          </div>
          <div data-pane-body="" className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[var(--call-lift,0px)]">
            {children}
          </div>
        </section>
      )}
      <Drawer
        open={split === false && Boolean(openKey)}
        onClose={onClose}
        title={title}
        widthClassName={widthClassName}
        onPrev={onPrev}
        onNext={onNext}
        prevDisabled={prevDisabled}
        nextDisabled={nextDisabled}
        navLabel={navLabel}
        navItemLabel={navItemLabel}
        announcement={announcement}
      >
        {children}
      </Drawer>
    </div>
  );
}
