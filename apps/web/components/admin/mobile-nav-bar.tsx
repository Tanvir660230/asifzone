"use client";

import { type ReactNode, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft, Search } from "lucide-react";
import { breadcrumbsFor, pageTitleFor, resolveNavNode, sectionBarFor } from "@/lib/admin/navigation";
import { isSettingsPath } from "@/lib/admin/settings-map";
import { useNavAccess } from "@/hooks/use-nav-access";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

/** The page the back button returns to: the nearest ancestor in the manifest that has a route. Null on a module's own
 * landing page, which is a tab-bar or More destination and has nowhere further up to go. */
export function useMobileBack(): { label: string; href: string } | null {
  const pathname = usePathname().replace(/\/+$/, "");
  const access = useNavAccess();
  const crumbs = breadcrumbsFor(pathname);
  // A group whose landing page is this page (Orders › Returns opens Returns in) is no step back: skip to the one above it.
  const parent = crumbs.slice(0, -1).reverse().find((c) => c.href && c.href !== pathname);
  // A record (a customer, a count) steps back to the list one level up its address, not the module's landing page: a
  // customer's back went to the inbox, Customers & inbox opening on Conversations (design programme 2026-12-24).
  const node = resolveNavNode(pathname);
  if (node?.kind === "detail") {
    const up = pathname.slice(0, pathname.lastIndexOf("/"));
    const list = up ? resolveNavNode(up) : undefined;
    if (list && list.route === up) {
      // the shorter name of the two: Orders, not "All orders"; Customers, not "Customers & inbox"
      const label = parent && parent.label.length < list.label.length ? parent.label : list.label;
      return { label, href: up };
    }
  }
  if (crumbs.length < 2 || !parent?.href) return null;
  // A page the section bar shows as a tab (SMS campaigns, Discounts) or one of that tab's own pages (Coupons beside
  // Flash sales) is a sibling, not a step down: no back arrow pointing at the module's first tab (design wave D12).
  // Settings has no section bar; its list stays the way back.
  if (node?.kind === "page" && access.ready && !isSettingsPath(pathname)) {
    const bar = sectionBarFor(pathname, access);
    const active = bar?.tabs.find((t) => t.href === bar.activeHref);
    if (bar && (bar.activeHref.split("?")[0] === pathname || node.parent === active?.node.id)) return null;
  }
  // A module crumb ("Customers & inbox") reads as the page it opens on ("Conversations") when that name is shorter: the
  // bar has room for about ten letters.
  const landing = resolveNavNode(parent.href.split("?")[0] ?? parent.href)?.label;
  return { label: landing && landing.length < parent.label.length ? landing : parent.label, href: parent.href };
}

/**
 * Phones only (below md): the toolbar as an iOS navigation bar. A back button to the parent page on the left, the page's
 * name in the middle, search and the console's actions on the right. The name stays out of the bar while the page's own
 * large title (its h1) is on screen, and slides in once that title scrolls under the bar — the way Settings and Mail do.
 */
export function MobileNavBar({ scrollRoot, onSearch, actions }: { scrollRoot: HTMLElement | null; onSearch: () => void; actions: ReactNode }) {
  const pathname = usePathname();
  const back = useMobileBack();
  const title = pageTitleFor(pathname) ?? "";
  const [largeTitleVisible, setLargeTitleVisible] = useState(true);
  // A page whose title lives in this bar on phones (PageHeader `titleInBar`): always shown, one size larger.
  const [titleInBar, setTitleInBar] = useState(false);

  useEffect(() => {
    if (!scrollRoot) return;
    let observer: IntersectionObserver | null = null;
    let observed: Element | null = null;
    let frame = 0;
    // Pages render their h1 once their data arrives, and may swap it — follow whichever h1 is on the page now.
    const sync = () => {
      frame = 0;
      const heading = scrollRoot.querySelector("main h1");
      if (heading === observed) return;
      observer?.disconnect();
      observed = heading;
      const inBar = Boolean(heading?.hasAttribute("data-title-in-bar"));
      setTitleInBar(inBar);
      if (!heading || inBar) {
        setLargeTitleVisible(false);
        return;
      }
      // The pinned chrome (this bar, plus the section bar when it shows) covers the top of the scroll box: a title
      // tucked under it counts as scrolled away.
      const chrome = scrollRoot.firstElementChild?.getBoundingClientRect().height ?? 0;
      observer = new IntersectionObserver(([entry]) => setLargeTitleVisible(entry?.isIntersecting ?? false), {
        root: scrollRoot,
        rootMargin: `-${Math.round(chrome)}px 0px 0px 0px`,
      });
      observer.observe(heading);
    };
    sync();
    const mutations = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(sync);
    });
    mutations.observe(scrollRoot, { childList: true, subtree: true });
    return () => {
      observer?.disconnect();
      mutations.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [scrollRoot, pathname]);

  return (
    <header className="flex h-header items-center gap-0.5 px-2 md:hidden">
      {back ? (
        <Link
          href={back.href}
          aria-label={`Back to ${back.label}`}
          className="-ml-0.5 flex h-11 min-w-0 max-w-[40vw] shrink-0 items-center rounded-full pr-1 text-ios-body text-accent active:opacity-50"
        >
          <ChevronLeft size={28} strokeWidth={2.2} className="-mr-0.5 shrink-0" aria-hidden />
          {/* Once the page's name is in the bar there is no room for both: the back button keeps only its chevron
              (its aria-label still names where it goes), so the name is readable instead of two clipped words. */}
          <span className={cn("truncate", !largeTitleVisible && title && "hidden")}><UiText>{back.label}</UiText></span>
        </Link>
      ) : (
        <span className="w-1 shrink-0" />
      )}

      <p
        aria-hidden={largeTitleVisible}
        className={cn(
          "pointer-events-none min-w-0 flex-1 truncate px-1.5 text-ios-body font-semibold text-fg transition-[opacity,transform] duration-base ease-smooth",
          back ? "text-center" : "text-left",
          titleInBar && "text-lg",
          largeTitleVisible ? "translate-y-1 opacity-0" : "translate-y-0 opacity-100",
        )}
      >
        <UiText>{title}</UiText>
      </p>

      <div className="flex shrink-0 items-center">
        <button
          type="button"
          onClick={onSearch}
          aria-label="Search"
          className="flex h-11 w-11 items-center justify-center rounded-full text-fg active:bg-accent/[0.06]"
        >
          <Search size={21} strokeWidth={2} />
        </button>
        {actions}
      </div>
    </header>
  );
}
