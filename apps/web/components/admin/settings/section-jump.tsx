"use client";

import { useEffect, useState } from "react";
import { UiText } from "@/components/ui/ui-text";
import type { SettingsSection } from "@/components/admin/settings/settings-context";

/** Short names for the chips that jump to a card inside a long settings pane. */
const SECTION_SHORT: Record<SettingsSection, string> = {
  store: "Store",
  seo: "SEO",
  newsletter: "Newsletter",
  contact: "Contact",
  contactOptions: "Chat & call",
  identity: "Address",
  policy: "Policy",
  productOrder: "Product order",
  confirmation: "Calls",
  exchanges: "Exchanges",
  dispatch: "Dispatch",
  alerts: "Warnings",
  buying: "Buying",
  courierFees: "Courier fees",
  production: "Production",
  features: "Switches",
  payments: "Payments",
  tax: "Tax",
  rewards: "Rewards",
};

/**
 * A row of chips at the top of a settings pane with three or more cards (design wave D8): each jumps to its card
 * (`#settings-section-<key>`), and the chip of the card in view is marked. Cards a pane doesn't draw (a module
 * switched off, no access) get no chip.
 */
export function SectionJump({ sections }: { sections: readonly SettingsSection[] }) {
  const [present, setPresent] = useState<SettingsSection[]>([]);
  const [active, setActive] = useState<SettingsSection | null>(null);

  useEffect(() => {
    const found = sections.filter((s) => document.getElementById(`settings-section-${s}`));
    setPresent(found);
    setActive(found[0] ?? null);
    // Opened at one card (a link from All rules): the cards are only here now, after the browser looked for it.
    const asked = found.find((s) => window.location.hash === `#settings-section-${s}`);
    if (asked) document.getElementById(`settings-section-${asked}`)?.scrollIntoView({ block: "start" });
    if (found.length < 3 || typeof IntersectionObserver === "undefined") return;
    const visible = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) visible.set(e.target.id, e.isIntersecting ? e.boundingClientRect.top : Infinity);
        // The topmost card still on screen is the one being read.
        let best: SettingsSection | null = null;
        let bestTop = Infinity;
        for (const s of found) {
          const top = visible.get(`settings-section-${s}`) ?? Infinity;
          if (top < bestTop) {
            bestTop = top;
            best = s;
          }
        }
        if (best) setActive(best);
      },
      { rootMargin: "-30% 0px -50% 0px" },
    );
    for (const s of found) {
      const el = document.getElementById(`settings-section-${s}`);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [sections]);

  if (present.length < 3) return null;
  return (
    <nav aria-label="Jump to" className="ui-settings-jump" data-testid="settings-jump">
      {present.map((s) => (
        <a
          key={s}
          href={`#settings-section-${s}`}
          className="ui-settings-pill"
          data-active={active === s ? "true" : undefined}
          aria-current={active === s ? "location" : undefined}
          onClick={() => setActive(s)}
        >
          <UiText>{SECTION_SHORT[s]}</UiText>
        </a>
      ))}
    </nav>
  );
}
