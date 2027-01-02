"use client";

import { usePathname, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { UiText } from "@/components/ui/ui-text";
import { NavTabs, navTabClass } from "@/components/ui/tabs";
import { ancestryOf, moduleOf, navNode, resolveNavNode, sectionTabsFor } from "@/lib/admin/navigation";
import { useNavAccess } from "@/hooks/use-nav-access";

/**
 * In-page section tabs derived from the navigation manifest (lib/admin/navigation.ts): the pages beside the current one
 * or a grouping page's own pages (Catalog setup's ten). Replaces the per-module subnav route arrays — the pages, labels,
 * order and visibility all come from the manifest.
 *
 * A module's own pages (Orders › All orders / Return requests) are the shell's section bar (components/admin/section-bar.tsx),
 * pinned under the toolbar, so here they'd say the same thing twice — only deeper tab sets like Catalog setup's render.
 */
export function ModuleTabs({ className = "mb-4", "aria-label": ariaLabel }: { className?: string; "aria-label"?: string }) {
  const pathname = usePathname();
  const access = useNavAccess();
  const tabs = sectionTabsFor(pathname, access);
  if (tabs.length === 0) return null;
  if (tabs.every((t) => moduleOf(t.node).id === t.node.parent)) return null;
  const current = resolveNavNode(pathname);
  const trail = current ? ancestryOf(current).map((n) => n.id) : [];
  const active = tabs.find((t) => trail.includes(t.node.id));
  // One row of tabs, at every width, right under the page's title (owner, 2026-12-04: the title sits at the same height
  // on every page, so nothing is drawn above it).
  const group = tabs[0]?.node.parent ? navNode(tabs[0].node.parent) : undefined;
  // Pages hardly anyone opens fold under "More tools" — except the one you're on, which keeps its tab so you see where you are.
  const shown = tabs.filter((t) => !t.node.rare || t === active);
  const folded = tabs.filter((t) => t.node.rare && t !== active);
  return (
    <NavTabs
      tabs={shown.map((t) => ({ label: t.node.label, href: t.href }))}
      activeHref={active?.href}
      scrollable={shown.length > 6}
      className={className}
      aria-label={ariaLabel ?? group?.label}
      trailing={folded.length > 0 ? <MoreTools items={folded.map((t) => ({ label: t.node.label, href: t.href }))} /> : undefined}
    />
  );
}

function MoreTools({ items }: { items: Array<{ label: string; href: string }> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        data-testid="more-tools"
        className={navTabClass(false)}
      >
        <UiText>More tools</UiText>
        <ChevronDown className="h-3.5 w-3.5" aria-hidden />
      </button>
      <DropdownMenu
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={ref}
        align="start"
        label="More tools"
        items={items.map((i) => ({ label: i.label, onClick: () => router.push(i.href) }))}
      />
    </>
  );
}
