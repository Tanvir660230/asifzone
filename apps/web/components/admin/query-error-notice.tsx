"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useQueryClient, type Query } from "@tanstack/react-query";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useUiWords } from "@/components/ui/ui-text";
import { errorPanels, failedParts } from "@/lib/admin/load-failures";

/**
 * One calm line when part of a page could not load. The admin frame shows it above every page, so a list or a figure whose
 * request failed never just looks empty. It watches the requests the page is showing right now, says why they failed, and
 * retries just those. It stays away when `ErrorState` panels already say all of it.
 */
export function QueryErrorNotice({ className }: { className?: string }) {
  const client = useQueryClient();
  const t = useUiWords();
  const [failed, setFailed] = useState<Query[]>([]);
  const [retrying, setRetrying] = useState(false);
  const panels = useSyncExternalStore(errorPanels.subscribe, errorPanels.count, () => 0);

  useEffect(() => {
    const cache = client.getQueryCache();
    let queued = false;
    const read = () => {
      queued = false;
      const next = failedParts(cache.findAll({ type: "active" }));
      // Same failed set → keep the old array, so a busy cache does not re-render the page.
      setFailed((prev) => (prev.length === next.length && prev.every((q, i) => q === next[i]) ? prev : next));
    };
    read();
    // Cache events can fire while another component renders; read after it, once per burst.
    const unsubscribe = cache.subscribe(() => {
      if (queued) return;
      queued = true;
      queueMicrotask(read);
    });
    return () => {
      queued = true;
      unsubscribe();
    };
  }, [client]);

  const retry = useCallback(async () => {
    setRetrying(true);
    try {
      await Promise.all(failed.map((q) => client.refetchQueries({ queryKey: q.queryKey, exact: true })));
    } finally {
      setRetrying(false);
    }
  }, [client, failed]);

  if (failed.length === 0 || (panels >= failed.length && !retrying)) return null;
  const reason = failed.map((q) => q.state.error).find((e): e is Error => e instanceof Error)?.message;
  return (
    <Alert
      variant="warning"
      className={className}
      title={failed.length === 1 ? "One part of this page couldn't load" : "Some parts of this page couldn't load"}
      action={
        <Button size="sm" variant="outline" loading={retrying} onClick={() => void retry()}>
          Retry
        </Button>
      }
    >
      {reason ? t("The server said: {reason}").replace("{reason}", () => reason) : "Check the connection and try again."}
    </Alert>
  );
}
