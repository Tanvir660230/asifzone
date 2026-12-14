"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound } from "lucide-react";
import { FormSection } from "@/components/admin/form-section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { describeApiError } from "@/lib/api-client";
import * as settingsApi from "@/lib/api/settings";
import { formatStoreDateTime } from "@/lib/format";

const QUERY_KEY = ["settings-service-keys"];

/**
 * Chat app keys: a trusted program (the Tahafi chat app) creates the chat orders the owner confirmed and reads their
 * status, without a staff login. A key opens only those actions (and reading a phone's past orders); it is shown once, then only its first characters.
 */
export function ServiceKeysSection() {
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirmDialog();
  const [name, setName] = useState("Tahafi chat app");
  const [created, setCreated] = useState<{ key: string; name: string } | null>(null);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: QUERY_KEY, queryFn: settingsApi.listServiceKeys });

  const create = useMutation({
    mutationFn: () => settingsApi.createServiceKey(name.trim()),
    onSuccess: (res) => {
      setCreated({ key: res.key, name: res.serviceKey.name });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError: (err) => toast.error(describeApiError(err, "Couldn't create the key")),
  });
  const revoke = useMutation({
    mutationFn: settingsApi.revokeServiceKey,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      toast.success("Key revoked. The program can no longer use it.");
    },
    onError: (err) => toast.error(describeApiError(err, "Couldn't revoke the key")),
  });

  async function onRevoke(id: string, keyName: string) {
    const ok = await confirm(`Revoke "${keyName}"? The program using it stops sending orders at once.`, { title: "Revoke key", confirmLabel: "Revoke" });
    if (ok) revoke.mutate(id);
  }

  function copyKey(key: string) {
    void navigator.clipboard.writeText(key).then(
      () => toast.success("Key copied"),
      () => toast.error("Couldn't copy. Select the key and copy it by hand."),
    );
  }

  const keys = data?.serviceKeys ?? [];
  return (
    <FormSection title="Chat app">
      {dialog}
      <div className="space-y-4 rounded-xl border border-line-subtle bg-surface p-4">
        <p className="max-w-2xl text-xs text-ink-500">
          A key lets the chat app send the orders you confirm there straight into Orders, read their status, and cancel one the courier does not have yet. It can do nothing else: no other
          page, no settings, no customer list. Paste it into the chat app once; it is shown only now.
        </p>

        {created ? (
          <div className="space-y-2 rounded-lg bg-ink-50 p-3 text-xs text-ink-600" role="status">
            <p className="font-medium text-ink-800">Copy this key now: it will not be shown again</p>
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 break-all font-mono text-xs text-ink-800" data-testid="service-key-value">
                {created.key}
              </p>
              <Button type="button" size="sm" variant="link" className="shrink-0 text-xs" onClick={() => copyKey(created.key)}>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy
              </Button>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={() => setCreated(null)}>
              Done, I saved it
            </Button>
          </div>
        ) : (
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) create.mutate();
            }}
          >
            <Field htmlFor="service-key-name" label="Name" className="min-w-[220px] flex-1">
              <Input id="service-key-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Button type="submit" size="sm" disabled={!name.trim() || create.isPending}>
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              {create.isPending ? "Creating…" : "Create key"}
            </Button>
          </form>
        )}

        {isLoading ? (
          <Skeleton className="h-12 w-full rounded-lg" />
        ) : isError ? (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <p className="text-danger-600">Couldn&apos;t load the keys.</p>
            <Button type="button" size="sm" variant="outline" onClick={() => refetch()}>
              Try again
            </Button>
          </div>
        ) : keys.length === 0 ? (
          <p className="text-xs text-ink-500">No keys yet.</p>
        ) : (
          <ul className="divide-y divide-line-subtle rounded-lg border border-line-subtle">
            {keys.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-ink-900">{k.name}</p>
                    <span className="font-mono text-xs text-ink-500">{k.prefix}…</span>
                    {k.revokedAt ? <Badge variant="neutral">Revoked</Badge> : <Badge variant="success">Active</Badge>}
                  </div>
                  <p className="mt-0.5 text-xs text-ink-500">
                    Created {formatStoreDateTime(k.createdAt)}
                    {k.admin ? ` by ${k.admin.name}` : ""} · {k.lastUsedAt ? `last used ${formatStoreDateTime(k.lastUsedAt)}` : "never used"}
                  </p>
                </div>
                {!k.revokedAt && (
                  <Button type="button" size="sm" variant="outline" disabled={revoke.isPending} onClick={() => onRevoke(k.id, k.name)}>
                    Revoke
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </FormSection>
  );
}
