"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ExternalLink, Menu, Plus, Search } from "lucide-react";
import { MobileBottomNav, Sidebar } from "@/components/admin/sidebar";
import { MobileNavBar, useMobileBack } from "@/components/admin/mobile-nav-bar";
import { MoreSheet } from "@/components/admin/more-sheet";
import { PhoneTables } from "@/components/admin/phone-tables";
import { SectionBar } from "@/components/admin/section-bar";
import { SettingsFrame } from "@/components/admin/settings/settings-frame";
import { isSettingsPath } from "@/lib/admin/settings-map";
import { Breadcrumbs } from "@/components/admin/breadcrumbs";
import { NotificationBell } from "@/components/admin/notification-bell";
import { PeriodChip } from "@/components/admin/period-chip";
import { CommandPalette, useCommandPaletteHotkey, useCreateCommands } from "@/components/admin/command-palette";
import { NAV_ICONS } from "@/components/admin/nav-icons";
import { ShortcutHelp } from "@/components/admin/shortcut-help";
import { CALL_RAIL_SLOT_ID } from "@/components/admin/softphone/softphone-dock";
import { SoftphoneProvider } from "@/components/admin/softphone/softphone-provider";
import { PhoneMenu } from "@/components/admin/softphone/phone-menu";
import { AdminLanguage } from "@/components/admin/admin-language";
import { AccountMenu } from "@/components/admin/account-menu";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { UiText } from "@/components/ui/ui-text";
import { Toaster } from "@/components/ui/toast";
import { PageViewBeacon } from "@/components/admin/page-view-beacon";
import { ModuleOffNotice } from "@/components/admin/module-off-notice";
import { QueryErrorNotice } from "@/components/admin/query-error-notice";
import { useQueryClient } from "@tanstack/react-query";
import { useNavAccess } from "@/hooks/use-nav-access";
import { useCurrentAdmin } from "@/hooks/use-current-admin";
import { useConsoleCache } from "@/lib/admin/query-persist";
import { useShortcut } from "@/hooks/use-shortcut";
import { useSidebarCollapse } from "@/hooks/use-sidebar-collapse";
import { useKeyboardFlag } from "@/hooks/use-keyboard-flag";
import { useNumberWheelGuard } from "@/hooks/use-number-wheel-guard";
import { documentTitleFor, goTargets, pageWidthFor, sectionBarFor } from "@/lib/admin/navigation";
import { cn } from "@/lib/utils";

/** Full class names, so Tailwind sees them (pageWidthFor). */
const PAGE_WIDTH_CLASS = { form: "max-w-[880px]", settings: "max-w-[1200px]", detail: "max-w-[1440px]", full: "max-w-[2400px]" } as const;

/** The console, in the language this person picked. */
export default function ShellLayout({ children }: { children: ReactNode }) {
  return (
    <AdminLanguage>
      <Shell>{children}</Shell>
    </AdminLanguage>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);
  const mobileBack = useMobileBack();
  const [paletteOpen, setPaletteOpen] = useCommandPaletteHotkey();
  const [createOpen, setCreateOpen] = useState(false);
  const createRef = useRef<HTMLButtonElement>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const access = useNavAccess();
  // What this admin last saw paints at once on the next open, while fresh answers load (lib/admin/query-persist.ts).
  useConsoleCache(useQueryClient(), useCurrentAdmin().data?.admin.id);
  const sidebar = useSidebarCollapse();
  useKeyboardFlag();
  useNumberWheelGuard();
  // The module's pages under the toolbar whenever the sidebar isn't listing them: under a collapsed rail, and below lg.
  // Settings draws its own grouped list beside the page (SettingsFrame), so it has no tab row on top.
  const inSettings = isSettingsPath(pathname);
  const sectionBar = access.ready && !inSettings ? sectionBarFor(pathname, access) : null;
  // One navigation rule at every width (owner, 2026-11-12): the sidebar lists modules, this bar lists the module's pages.
  const sectionBarMode = "always" as const;
  // The Create menu: the navigation manifest's create commands this admin may run, each with its module's icon.
  const createItems = useCreateCommands().map((c) => ({
    label: c.label,
    icon: c.node.icon ? NAV_ICONS[c.node.icon] : Plus,
    onClick: () => router.push(c.route),
  }));

  // Page titles come from the navigation manifest — one place names every admin page.
  useEffect(() => {
    document.title = documentTitleFor(pathname);
  }, [pathname]);

  // Drawers, popovers and menus portal into <body>, outside the shell's element below — the body carries the admin
  // surface too while the console is mounted, so they get the same tokens (and lose them again on the storefront).
  useEffect(() => {
    document.body.dataset.surface = "admin";
    return () => {
      delete document.body.dataset.surface;
    };
  }, []);

  // Global shortcuts (lib/admin/shortcuts.ts). They stand down while typing or while any overlay is open.
  useShortcut("create.open", () => setCreateOpen(true), { enabled: createItems.length > 0 });
  useShortcut("help.open", () => setHelpOpen(true));
  useShortcut("search.focus", () => {
    // A page that has its own search box marks it with data-page-search; otherwise "/" opens the palette.
    const field = document.querySelector<HTMLInputElement>("[data-page-search]");
    if (field) field.focus();
    else setPaletteOpen(true);
  });
  useShortcut("nav.goTo", (_event, key) => {
    const target = goTargets(access).find((t) => t.key === key);
    if (target) router.push(target.href);
  });

  // "⌘K" on Apple keyboards, "Ctrl K" elsewhere — read after mount, the server can't know.
  const [modKey, setModKey] = useState("Ctrl");
  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setModKey("⌘");
  }, []);

  return (
    // The browser softphone wraps the whole console: a call keeps going while staff move between pages.
    <SoftphoneProvider>
    {/* data-surface="admin": the Store Console's own tokens (Apple-style, light only), whatever the store's brand theme.
        On this element for the server render; portalled overlays get it from <body> (effect above). */}
    <div
      data-surface="admin"
      data-shell=""
      data-section-bar={sectionBar ? sectionBarMode : undefined}
      // On phones the navigation bar's back button replaces the page's own "Back to …" link (globals.css).
      data-nav-back={mobileBack ? "" : undefined}
      // h-dvh, not h-screen: on phones 100vh is the height with the browser's toolbars hidden, so a 100vh shell runs
      // under Safari's and Chrome's bottom toolbar — taking the tab bar with it. The dynamic viewport is what's visible.
      // Printing: the shell and its scroll column become plain full-height blocks. Otherwise a print gets one screen of
      // the page (a screen-tall box that scrolls), and forced page breaks inside flex items are dropped.
      className="relative flex h-dvh overflow-hidden bg-canvas font-sans text-fg print:block print:h-auto print:overflow-visible"
    >
      {/* First stop for keyboard users: past the sidebar and toolbar straight to the page. */}
      <a
        href="#main-content"
        className="sr-only z-overlay rounded-full bg-fg px-4 py-2 text-sm font-medium text-surface focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>
      {/* Its own layer above the page column: the rail's flyouts live inside the sidebar's (blurred, so stacking) box and
          would otherwise paint under the page's cards. */}
      <div className="relative z-sticky print:hidden">
        <Sidebar collapsed={sidebar.collapsed} onToggleCollapsed={sidebar.toggle} mobileOpen={mobileNavOpen} onCloseMobile={() => setMobileNavOpen(false)} />
      </div>
      {/* min-w-0 overrides the flex item's default min-width:auto — without it, a flex child never
          shrinks below its content's natural width (e.g. a wide table), which forces the whole page
          wider than the viewport instead of letting that content scroll within itself.

          This column owns its own vertical scroll (h-screen + overflow-y-auto on the outer flex
          container) so the sidebar next to it — a plain in-flow flex item, not itself fixed/sticky —
          never scrolls out of view: it only ever needs to be as tall as this column's viewport-height
          box, never as tall as the page content inside it.

          Below lg the mobile bottom bar sits UNDER that scrolling box, in normal flow — not fixed over it — so the
          scroll viewport ends above the bar and no content (or a page's own sticky toolbar) can be hidden behind it. */}
      <div className="flex min-w-0 flex-1 flex-col print:block">
        <div ref={setScrollRoot} className="relative flex min-w-0 flex-1 flex-col overflow-y-auto print:block print:overflow-visible">
          {/* The toolbar (macOS-style): where you are on the left, one search for everything in the middle, actions on the
              right — three columns so the search stays centred whatever the breadcrumb's length. */}
          {/* Toolbar and section bar share one pinned, translucent layer — one material, one bottom edge. */}
          <div data-admin-chrome="" className="sticky top-0 z-chrome shrink-0 border-b border-accent/[0.07] bg-surface/85 pt-[env(safe-area-inset-top)] backdrop-blur-xl backdrop-saturate-150 print:hidden">
            <MobileNavBar
              scrollRoot={scrollRoot}
              onSearch={() => setPaletteOpen(true)}
              actions={
                <>
                  {createItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCreateOpen(true)}
                      aria-label="Create"
                      aria-haspopup="menu"
                      className="flex h-11 w-11 items-center justify-center rounded-full text-fg active:bg-accent/[0.06]"
                    >
                      <Plus size={23} strokeWidth={2} />
                    </button>
                  )}
                  <PhoneMenu className="h-11 w-11" />
                  <NotificationBell />
                  <span className="ml-1">
                    <AccountMenu onShowShortcuts={() => setHelpOpen(true)} />
                  </span>
                </>
              }
            />
            <header className="hidden h-header grid-cols-[1fr_auto_1fr] items-center gap-4 px-4 sm:px-6 md:grid">
              <div className="flex min-w-0 items-center gap-2">
                <button onClick={() => setMobileNavOpen(true)} className="-ml-1 flex h-10 w-10 items-center justify-center rounded-full text-fg-muted hover:bg-accent/[0.05] lg:hidden" aria-label="Open menu">
                  <Menu size={20} />
                </button>
                <Breadcrumbs titleOnLanding className="hidden min-w-0 md:flex" />
              </div>

              <button
                onClick={() => setPaletteOpen(true)}
                className="flex h-10 w-10 items-center justify-center gap-2 rounded-full text-fg-muted transition-[border-color,box-shadow,background-color] duration-fast ease-smooth hover:bg-accent/[0.05] sm:w-[min(480px,30vw)] sm:justify-start sm:rounded-xl sm:border sm:border-line sm:bg-canvas sm:px-3 sm:hover:border-line-strong sm:hover:bg-surface sm:hover:shadow-xs"
                aria-label="Search"
              >
                <Search size={16} className="shrink-0" />
                <span className="hidden truncate text-sm text-fg-subtle sm:inline"><UiText>Search orders, products, customers…</UiText></span>
                <kbd className="ml-auto hidden shrink-0 rounded-md border border-line bg-surface px-1.5 py-0.5 font-sans text-xs font-medium text-fg-subtle sm:inline">
                  {modKey} K
                </kbd>
              </button>

              <div className="flex items-center justify-end gap-1">
                {createItems.length > 0 && (
                  <>
                    <button
                      ref={createRef}
                      onClick={() => setCreateOpen((o) => !o)}
                      aria-label="Create"
                      aria-haspopup="menu"
                      aria-expanded={createOpen}
                      title="Create"
                      className="flex h-10 w-10 items-center justify-center rounded-full text-fg transition-colors duration-fast ease-smooth hover:bg-accent/[0.06] hover:text-fg"
                    >
                      <Plus size={19} />
                    </button>
                    <DropdownMenu open={createOpen} onClose={() => setCreateOpen(false)} anchorRef={createRef} items={createItems} />
                  </>
                )}
                <Link
                  href="/"
                  // Opens in a new tab — prefetching the storefront would only load its JS and hero images into the admin.
                  prefetch={false}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="View store (opens in a new tab)"
                  title="View store"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-fg transition-colors duration-fast ease-smooth hover:bg-accent/[0.06] hover:text-fg"
                >
                  <ExternalLink size={17} />
                </Link>
                <PeriodChip className="mr-1" />
                <PhoneMenu />
                <NotificationBell />
                <span className="mx-2 h-5 w-px bg-accent/[0.1]" aria-hidden />
                <AccountMenu onShowShortcuts={() => setHelpOpen(true)} />
              </div>
            </header>
            <SectionBar bar={sectionBar} mode={sectionBarMode} />
          </div>
          {/* The page can always scroll its last line clear of a floating call (--call-lift, globals.css). */}
          <main id="main-content" tabIndex={-1} className="flex-1 outline-none px-4 pb-[calc(1.5rem+var(--call-lift,0px))] pt-4 sm:px-page sm:pb-[calc(2rem+var(--call-lift,0px))] sm:pt-5 print:p-0">
            {/* Full screen for data pages; one record (order, customer, New order) up to 1440px; one narrower column for
                forms (pageWidthFor). All start at the page's left edge,
                so the title, the first field and the first column sit in the same place on every page (owner, 2026-12-04:
                alignment). The 2400px ceiling only matters on ultra-wide monitors, where a row would be too long to follow. */}
            <div className={cn("w-full", PAGE_WIDTH_CLASS[pageWidthFor(pathname)])}>
              {!inSettings && <ModuleOffNotice />}
              <QueryErrorNotice className="mb-4 print:hidden" />
              {inSettings ? <SettingsFrame>{children}</SettingsFrame> : children}
            </div>
          </main>
        </div>
        {/* Phones get the More sheet; tablets (md up to lg) the full sidebar as a drawer. */}
        <MobileBottomNav onOpenMore={() => (window.matchMedia("(min-width: 768px)").matches ? setMobileNavOpen(true) : setMoreOpen(true))} />
      </div>
      {/* The call in progress, from laptop width up: its own column, so it never covers the page or the order drawer
          (components/admin/softphone/softphone-dock.tsx). Empty, and zero wide, when there is no call. */}
      <div id={CALL_RAIL_SLOT_ID} className="hidden shrink-0 lg:flex print:hidden" />
      <PhoneTables />
      <MoreSheet open={moreOpen} onClose={() => setMoreOpen(false)} onSearch={() => setPaletteOpen(true)} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <ShortcutHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
      <Toaster placement="top" />
      <PageViewBeacon />
    </div>
    </SoftphoneProvider>
  );
}
