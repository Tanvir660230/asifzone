"use client";

import { Lock, type LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/**
 * A page this admin's role can't open (ERP UI plan, tab 21 §3): says so plainly and who can change it, and shows no figure,
 * count or badge from the page. The sidebar never links here — it only appears when someone follows an old link or a
 * bookmark. The API refuses the page's calls either way.
 */
export function PermissionState({ page, icon = Lock, className }: { page: string; icon?: LucideIcon; className?: string }) {
  const t = useUiWords();
  return (
    <EmptyState
      icon={icon}
      title={fill(t("You don't have access to {page}"), { page: t(page) })}
      description="Your role doesn't include this page. Ask an owner if you need it."
      className={className}
      testId="permission-state"
    />
  );
}
