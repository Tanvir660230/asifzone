"use client";

import { useCallback, useEffect, useState } from "react";
import { useQueryClient, type Query, type QueryKey } from "@tanstack/react-query";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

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
    const read = () =>
      setFailed(cache.findAll({ type: "active" }).filter((q) => q.state.status === "error" && q.state.fetchStatus === "idle" && (!match || match(q.queryKey))));
    read();
    return cache.subscribe(read);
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
