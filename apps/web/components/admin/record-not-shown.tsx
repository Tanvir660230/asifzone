import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { ApiError } from "@/lib/api-client";

/** One record's page when the record didn't come: "not here" only when the server said so (404), otherwise a failed load
 * with Try again. Saying "not found" while the server is unreachable makes people think it was deleted. */
export function RecordNotShown({ error, onRetry, icon, goneTitle, failedTitle, backHref, backLabel }: {
  error: unknown;
  onRetry: () => void;
  icon: LucideIcon;
  goneTitle: string;
  failedTitle: string;
  backHref: string;
  backLabel: string;
}) {
  if (error instanceof ApiError && error.status === 404) {
    return <EmptyState icon={icon} title={goneTitle} action={<Link href={backHref} className={buttonVariants({ variant: "outline", size: "sm" })}>{backLabel}</Link>} />;
  }
  return <ErrorState title={failedTitle} onRetry={onRetry} />;
}
