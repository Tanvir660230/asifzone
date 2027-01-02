"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Button, buttonVariants } from "@/components/ui/button";
import { reportClientError } from "@/lib/report-client-error";
import { CHUNK_RELOAD_KEY, isChunkLoadError, shouldReloadForChunkError } from "@/lib/chunk-error";
import { sessionGet, sessionSet } from "@/lib/safe-storage";
import { UiText } from "@/components/ui/ui-text";

/** One admin page broke: say so in the page's place and keep the console around it — sidebar, tab bar and search stay
 * usable, so the way out is one tap. Before this boundary (ERP v2, 2026-12) any page error blanked the whole admin.
 * Next resets the boundary on navigation, so moving to another page clears it. */
export default function AdminPageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const chunkError = isChunkLoadError(error);
  useEffect(() => {
    reportClientError(error, "boundary", error.digest);
    // Part of the console's code didn't download (weak connection, or a tab from before a deploy): one fresh load
    // usually fixes it, so do it once by itself instead of showing this screen.
    if (chunkError && shouldReloadForChunkError(sessionGet(CHUNK_RELOAD_KEY))) {
      sessionSet(CHUNK_RELOAD_KEY, String(Date.now()));
      window.location.reload();
    }
  }, [error, chunkError]);

  return (
    <div role="alert" className="py-10" data-testid="admin-page-error">
      <EmptyState
        icon={AlertTriangle}
        tone="danger"
        title="This page couldn't open"
        description={
          chunkError
            ? "Part of the console didn't download. Reloading fixes it."
            : "Something on this page went wrong. Try again — the rest of the console still works."
        }
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => (chunkError ? window.location.reload() : reset())}>
              {chunkError ? "Reload" : "Try again"}
            </Button>
            <Link href="/admin/dashboard" className={buttonVariants({ variant: "outline" })}>
              <UiText>Dashboard</UiText>
            </Link>
          </div>
        }
      />
      {error.digest && <p className="mt-2 text-center text-xs text-fg-subtle"><UiText>Error code {error.digest}</UiText></p>}
    </div>
  );
}
