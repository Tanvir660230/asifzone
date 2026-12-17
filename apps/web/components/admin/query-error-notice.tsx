"use client";

import { useCallback, useEffect, useState } from "react";
import { useQueryClient, type Query, type QueryKey } from "@tanstack/react-query";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";

/** A missing permission or a record that is gone is not a loading problem: those parts say so themselves. */
const shown = (q: Query) => !(q.state.error instanceof ApiError && [401, 403, 404].includes(q.state.error.status));

/**
 * One calm line when part of a page could not load — for pages made of many independent figures (Reports, Inventory,
 * Payments) whose sections simply stay empty when their request fails. It watches the requests the page is showing
 * right now, says how many failed and why, and retries just those. A page with one main request shows `ErrorState`
 * instead.
 */
export function QueryErrorNotice({ match, className }: { match?: (key: QueryKey) => boolean; className?: string }) {
  const client = useQueryClient();
  const [failed, setFailed] = useState<Query[]>([]);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    const cache = client.getQueryCache();
    let queued = false;
    const read = () => {
      queued = false;
      const next = cache
        .findAll({ type: "active" })
        .filter((q) => q.state.status === "error" && q.state.fetchStatus === "idle" && shown(q) && (!match || match(q.queryKey)));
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
  }, [client, match]);

  const retry = useCallback(async () => {
    setRetrying(true);
    try {
      await Promise.all(failed.map((q) => client.refetchQueries({ queryKey: q.queryKey, exact: true })));
    } finally {
      setRetrying(false);
    }
  }, [client, failed]);

  if (failed.length === 0) return null;
  const reason = failed.map((q) => q.state.error).find((e): e is Error => e instanceof Error)?.message;
  return (
    <Alert
      variant="warning"
      className={className}
      title={failed.length === 1 ? "One part of this page couldn't load" : `${failed.length} parts of this page couldn't load`}
      action={
        <Button size="sm" variant="outline" loading={retrying} onClick={() => void retry()}>
          Retry
        </Button>
      }
    >
      {reason ? `The server said: ${reason}` : "Check the connection and try again."}
    </Alert>
  );
}
