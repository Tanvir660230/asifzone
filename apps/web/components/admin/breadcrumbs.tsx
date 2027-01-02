"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { breadcrumbsFor, moduleOf, resolveNavNode } from "@/lib/admin/navigation";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

/** Where this page sits — derived from the navigation manifest. Shown only below a module's landing page (a module
 * page's own header already says where you are) — unless `titleOnLanding`: the toolbar then names the module, so its
 * left side is never an empty strip. */
export function Breadcrumbs({ className, titleOnLanding = false }: { className?: string; titleOnLanding?: boolean }) {
  const pathname = usePathname();
  const crumbs = breadcrumbsFor(pathname);
  const node = resolveNavNode(pathname);
  if (crumbs.length === 1 && titleOnLanding && node) {
    // The module's own name, as the sidebar writes it.
    return <p className={cn("min-w-0 truncate text-base font-semibold tracking-[-0.01em] text-fg", className)}><UiText>{moduleOf(node).label}</UiText></p>;
  }
  if (crumbs.length < 2) return null;
  // The toolbar has room for two: where it sits and the page itself. The page keeps its name; the parent gives way first
  // (before, every crumb shrank alike and an order read "Ord… › Or…").
  const shown = crumbs.slice(-2);
  return (
    <nav aria-label="Breadcrumb" className={cn("min-w-0", className)}>
      <ol className="flex min-w-0 items-center gap-1 text-sm text-fg-muted">
        {shown.map((crumb, i) => (
          <li key={`${crumb.label}-${i}`} className={cn("flex min-w-0 items-center gap-1", i === shown.length - 1 ? "shrink" : "max-w-[10rem] shrink-[6]")}>
            {i > 0 && <ChevronRight size={13} className="shrink-0 text-line-strong" aria-hidden />}
            {crumb.href ? (
              <Link href={crumb.href} className="truncate hover:text-fg">
                <UiText>{crumb.label}</UiText>
              </Link>
            ) : (
              <span aria-current="page" className="truncate font-medium text-fg">
                <UiText>{crumb.label}</UiText>
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
