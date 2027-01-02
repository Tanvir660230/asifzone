"use client";

import Link from "next/link";
import { BellRing, ChevronDown, ChevronRight } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { ListPage } from "@/components/admin/patterns/list-page";
import { OwnerHome } from "@/components/admin/finance/owner-home";
import { useCapabilities } from "@/hooks/use-capability";
import { useNavAccess } from "@/hooks/use-nav-access";
import { navChildren, navNode, type NavAccess, type NavItem } from "@/lib/admin/navigation";
import { UiText } from "@/components/ui/ui-text";

/** The menu sections the map covers, in sidebar order (ERP v2): Money & books (Books is one of its groups), Stock & buying ›
 * Suppliers & bills (supplier bills moved there, owner Q2), Reports › product costs and purchasing reports (Profit is a
 * group of Money since docs/FINANCE_SIMPLE.md), Settings › Books setup. Store
 * analytics is not a money page, so Reports lists only its book-side pages. */
const SECTIONS: Array<{ id: string; label?: string }> = [
  { id: "finance" },
  { id: "inventory.suppliers", label: "Stock & buying › Suppliers & bills" },
  { id: "analytics" },
  { id: "settings.books" },
];
const IN_MAP = (item: NavItem) => item.node.id !== "finance.home" && item.node.id !== "analytics.ai-assistant" && item.node.kind !== "report";

/** One heading per section for its loose pages, and one per grouping page (Money › Money coming in) for its own pages. */
function mapGroups(access: NavAccess) {
  return SECTIONS.flatMap(({ id, label: heading }) => {
    const section = navNode(id)!;
    const items = navChildren(id, access).filter(IN_MAP);
    const loose = items.filter((i) => i.children.length === 0);
    const grouped = items.filter((i) => i.children.length > 0);
    return [
      ...(loose.length ? [{ id, label: heading ?? section.label, description: undefined as string | undefined, pages: loose }] : []),
      ...grouped.map((g) => ({ id: g.node.id, label: `${section.label} › ${g.node.label}`, description: g.node.description, pages: g.children })),
    ];
  });
}

/**
 * Finance's front door (docs/FINANCE_OWNER_HOME.md): how the month is going, where the money is, who is owed what and
 * what needs doing, with one Add for everyday entries. Every other finance page is one tap away in the map, folded
 * below. Roles that only see payments get the map (their pages), not the books' figures.
 */
export default function FinanceOverviewPage() {
  const { can, ready } = useCapabilities();
  const books = can("finance.view");

  return (
    <ListPage title="Money" description="How the month is going, where your money is and who is owed what." className="space-y-8 max-sm:space-y-4" tabs={false}>
      {ready && books && <OwnerHome />}
      {ready && !books && (
        <Alert variant="info" title="You see the payments side of Money">
          <UiText>The books — money accounts, profit and suppliers — are visible to the owner. Your pages are listed below.</UiText>
        </Alert>
      )}
      {ready && books ? (
        <details className="liquid group px-5 py-4 sm:px-6" data-testid="finance-map-fold">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium text-fg [&::-webkit-details-marker]:hidden">
            <span><UiText>All money and books pages</UiText><span className="block text-xs font-normal text-fg-muted"><UiText>Accounts, bills, payments, the books, profit reports and books setup</UiText></span></span>
            <ChevronDown className="h-4 w-4 text-fg-muted transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="mt-5"><FinanceMap /></div>
        </details>
      ) : (
        <FinanceMap />
      )}
    </ListPage>
  );
}

function FinanceMap() {
  const access = useNavAccess();
  if (!access.ready) return null;
  const top = ["finance.attention"].map((id) => navNode(id)).filter((n) => n && (!n.capability || access.can(n.capability)));
  const groups = mapGroups(access);
  return (
    <section aria-labelledby="finance-map-title" data-testid="finance-map">
      <div className="mb-1 flex items-center gap-2">
        <h2 id="finance-map-title" className="ui-heading"><UiText>Everything in Money and Books</UiText></h2>
      </div>
      <p className="mb-4 text-sm text-fg-muted"><UiText>Every finance page, grouped the way the menu is. Not sure where something lives? Start here.</UiText></p>
      <div className="gap-x-10 md:columns-2">
        {groups.map(({ id, label, description, pages }) => (
          <div key={id} className="mb-7 break-inside-avoid">
            <h3 className="ui-subheading"><UiText>{label}</UiText></h3>
            {description && <p className="mt-0.5 text-xs text-fg-muted"><UiText>{description}</UiText></p>}
            <ul className="mt-2 divide-y divide-line-subtle border-y border-line-subtle">
              {pages.map(({ node: page, href }) => (
                <li key={page.id}>
                  <Link href={href} className="group flex items-center gap-3 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm text-fg group-hover:text-accent"><UiText>{page.label}</UiText></span>
                      {page.description && <span className="block text-xs text-fg-muted"><UiText>{page.description}</UiText></span>}
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-line-strong group-hover:text-accent" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {top.length > 0 && (
        <p className="mt-6 flex items-center gap-2 text-sm text-fg-muted">
          <BellRing className="h-4 w-4 text-fg-subtle" aria-hidden />
          <UiText>Problems in the books are on <Link href="/admin/dashboard?queue=finance#work-queue" className="text-accent underline-offset-2 hover:underline"><UiText>Home</UiText></Link>; closing the month is on <Link href="/admin/finance/month-end" className="text-accent underline-offset-2 hover:underline"><UiText>Month-end</UiText></Link>.</UiText>
        </p>
      )}
    </section>
  );
}
