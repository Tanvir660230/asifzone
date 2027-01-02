"use client";

import { Suspense, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  HardDrive,
  ClipboardPen,
  SlidersHorizontal,
  FileText,
  Headphones,
  History,
  MapPin,
  Megaphone,
  Tag,
  Tags,
  Workflow,
  MessageSquareText,
  Activity,
  Palette,
  Plug,
  Truck,
  Users,
  Wallet,
  ListChecks,
  Milestone,
  ListPlus,
  type LucideIcon,
} from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { SearchInput } from "@/components/ui/search-input";
import { useNavAccess } from "@/hooks/use-nav-access";
import { activeSettingsItem, filterSettings, settingsGroupsFor, type SettingsGroup, type SettingsIcon } from "@/lib/admin/settings-map";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";

const ICONS: Record<SettingsIcon, LucideIcon> = {
  store: Palette,
  contact: Headphones,
  orders: Truck,
  checkout: CreditCard,
  zones: MapPin,
  rules: Workflow,
  payment: Wallet,
  integrations: Plug,
  ads: Megaphone,
  labels: Tag,
  papers: FileText,
  neworder: ClipboardPen,
  statuses: Milestone,
  allrules: SlidersHorizontal,
  reasons: ListChecks,
  tags: Tags,
  fields: ListPlus,
  sms: MessageSquareText,
  team: Users,
  audit: History,
  books: BookOpen,
  health: Activity,
  storage: HardDrive,
};

/**
 * Every settings page is drawn inside this frame (the shell decides, lib/admin/settings-map.ts): one grouped list of every
 * setting beside the page on a computer; on a phone, Settings opens on that list and each page has a way back to it.
 */
export function SettingsFrame({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="min-w-0">{children}</div>}>
      <Frame>{children}</Frame>
    </Suspense>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const pane = useSearchParams().get("pane");
  const access = useNavAccess();
  const t = useUiWords();
  const [query, setQuery] = useState("");
  const groups = access.ready ? settingsGroupsFor(access) : [];
  const shown = filterSettings(groups, query, t);
  const active = activeSettingsItem(pathname, pane);
  // A phone opening Settings itself sees the list first, like the Settings app; a link to a pane opens the pane.
  const inSettingsItself = pathname.replace(/\/+$/, "") === "/admin/settings";
  const phoneHome = inSettingsItself && pane === null;

  const search = <SearchInput value={query} onChange={setQuery} placeholder="Find a setting" aria-label="Find a setting" />;
  const empty = query && shown.length === 0 ? <p className="px-3 py-4 text-sm text-fg-subtle"><UiText>No setting matches &ldquo;{query}&rdquo;.</UiText></p> : null;

  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-8 xl:grid-cols-[16rem_minmax(0,56rem)]" data-testid="settings-frame">
      <aside aria-label="All settings" className="sticky top-[calc(var(--density-chrome,4rem)+1rem)] hidden max-h-[calc(100dvh-var(--density-chrome,4rem)-2rem)] flex-col gap-3 overflow-y-auto pb-6 lg:flex">
        {search}
        <nav aria-label="Settings" className="flex flex-col gap-4">
          {shown.map((group) => (
            <RailGroup key={group.label} group={group} active={active} />
          ))}
          {empty}
        </nav>
      </aside>

      <div className={cn("min-w-0", phoneHome && "hidden lg:block")}>
        {/* A settings page of its own (/admin/settings/sms) gets its way back from the phone's navigation bar; a pane of
            Settings itself (?pane=…) is the same address, so the bar has none and this link is the way back. */}
        <Link
          href="/admin/settings"
          className={cn("mb-3 min-h-10 items-center gap-1 text-sm font-medium text-fg-muted hover:text-fg lg:hidden", inSettingsItself ? "inline-flex" : "hidden md:inline-flex")}
        >
          <ChevronLeft size={16} aria-hidden="true" /> <UiText>All settings</UiText>
        </Link>
        {children}
      </div>

      {/* After the page in the document, so the page's own title is the first heading on a computer. */}
      {phoneHome && (
        <div className="space-y-4 lg:hidden" data-testid="settings-home">
          <PageHeader title="Settings" description="Your store, selling, messages, team and books." />
          {search}
          {shown.map((group) => (
            <section key={group.label} aria-labelledby={`settings-group-${group.label}`}>
              <h2 id={`settings-group-${group.label}`} className="mb-1.5 px-1 text-xs font-medium text-fg-subtle">
                <UiText>{group.label}</UiText>
              </h2>
              <ul className="divide-y divide-line-subtle overflow-hidden rounded-2xl bg-surface ring-1 ring-line-subtle">
                {group.items.map((item) => {
                  const Icon = ICONS[item.icon];
                  return (
                    <li key={item.id}>
                      <Link href={item.href} className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors duration-fast ease-smooth active:bg-surface-muted">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-fg-muted">
                          <Icon size={16} aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-fg"><UiText>{item.label}</UiText></span>
                          <span className="block truncate text-xs text-fg-subtle"><UiText>{item.hint}</UiText></span>
                        </span>
                        <ChevronRight size={16} className="shrink-0 text-fg-subtle" aria-hidden="true" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {empty}
        </div>
      )}
    </div>
  );
}

function RailGroup({ group, active }: { group: SettingsGroup; active: string | null }) {
  const t = useUiWords();
  return (
    <div>
      <p className="mb-1 px-3 text-xs font-medium text-fg-subtle"><UiText>{group.label}</UiText></p>
      <ul className="flex flex-col gap-0.5">
        {group.items.map((item) => {
          const Icon = ICONS[item.icon];
          const on = item.id === active;
          return (
            <li key={item.id}>
              <Link
                href={item.href}
                title={t(item.hint)}
                aria-current={on ? "page" : undefined}
                data-active={on ? "true" : undefined}
                className="ui-settings-nav-item items-center py-1.5"
              >
                <span className="ui-settings-nav-icon mt-0">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="truncate text-sm font-medium"><UiText>{item.label}</UiText></span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
