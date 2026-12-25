"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { BulkReceiveRow } from "@clothing-brand/shared";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SegmentedControl } from "@/components/ui/tabs";
import { Spinner } from "@/components/ui/spinner";
import { CountedSinceQuestion } from "@/components/admin/parcel-scans/counted-since-question";
import { getErrorMessage } from "@/lib/api-client";
import { formatStoreDate } from "@/lib/format";
import { bulkReceiveParcels } from "@/lib/api/parcel-scans";
import { settleIdempotencyKey } from "@/lib/idempotency";
import { toast } from "@/components/ui/toast";
import { invalidateOrderQueries } from "./order-domain";

type Condition = "GOOD" | "DAMAGED";

/** "These came back": many returned parcels received at once, the customer kept nothing, all in one condition. The
 * preview (the server's own decision, nothing changed) shows which parcels will be received and which are left for a
 * person, and why; confirming receives each through the scanner's receive. */
export function BulkReceiveDialog({ open, orderIds, onClose, onDone }: { open: boolean; orderIds: string[]; onClose: () => void; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [condition, setCondition] = useState<Condition>("GOOD");
  const [rows, setRows] = useState<BulkReceiveRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [alreadyCounted, setAlreadyCounted] = useState<boolean | null>(null);

  // A string key: the caller builds a new array every render, and the preview must not refetch on each one.
  const idsKey = orderIds.join(",");
  useEffect(() => {
    if (!open) return;
    let live = true;
    setRows(null);
    setError(null);
    setDone(false);
    setAlreadyCounted(null);
    bulkReceiveParcels({ orderIds: idsKey.split(","), condition, dryRun: true })
      .then((r) => live && setRows(r.rows))
      .catch((e) => live && setError(getErrorMessage(e, "Couldn't check these parcels")));
    return () => {
      live = false;
    };
  }, [open, idsKey, condition]);

  const toReceive = rows?.filter((r) => r.action === "RECEIVE") ?? [];
  const units = toReceive.reduce((s, r) => s + r.units, 0);
  // Counted on the shelf after they were scanned back: a person says whether that count had them.
  const counted = toReceive.filter((r) => r.countedOn);
  const countedAt = counted.reduce<string | null>((latest, r) => (!latest || r.countedOn! > latest ? r.countedOn : latest), null);
  const countedUnits = counted.reduce((s, r) => s + r.countedUnits, 0);
  const added = condition === "DAMAGED" ? 0 : units - (alreadyCounted ? countedUnits : 0);
  const waitingForAnswer = counted.length > 0 && alreadyCounted === null;

  async function confirm() {
    setBusy(true);
    try {
      const result = await bulkReceiveParcels({ orderIds: toReceive.map((r) => r.orderId), condition, ...(counted.length && alreadyCounted !== null ? { alreadyCounted } : {}), dryRun: false });
      settleIdempotencyKey("parcel-receive-bulk");
      setRows(result.rows);
      setDone(true);
      const received = result.rows.filter((r) => r.action === "RECEIVED").length;
      const failed = result.rows.filter((r) => r.action === "FAILED").length;
      if (received) toast.success(`${received} parcel${received === 1 ? "" : "s"} received`);
      if (failed) toast.error(`${failed} couldn't be received — see the list`);
      invalidateOrderQueries(queryClient);
      onDone();
    } catch (e) {
      setError(getErrorMessage(e, "Couldn't receive these parcels"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="These parcels came back"
      description="The customer kept nothing. Choose the condition everything came back in."
      footer={
        done ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={confirm} loading={busy} disabled={!toReceive.length || waitingForAnswer} data-testid="bulk-receive-confirm">
              {toReceive.length ? `Receive ${toReceive.length} parcel${toReceive.length === 1 ? "" : "s"}` : "Nothing to receive"}
            </Button>
          </>
        )
      }
    >
      {!done && (
        <SegmentedControl
          aria-label="Condition"
          value={condition}
          onChange={(v) => setCondition(v as Condition)}
          options={[
            { value: "GOOD", label: "Good, back to stock" },
            { value: "DAMAGED", label: "Damaged, written off" },
          ]}
        />
      )}
      {error && (
        <Alert variant="danger" title="Something went wrong" className="mt-3">
          {error}
        </Alert>
      )}
      {!rows && !error && (
        <div className="flex items-center gap-2 py-6 text-sm text-fg-muted max-sm:py-5">
          <Spinner size={14} /> Checking each parcel…
        </div>
      )}
      {rows && (
        <>
          {!done && countedAt && <CountedSinceQuestion at={countedAt} parcels={counted.length} value={alreadyCounted} onChange={setAlreadyCounted} />}
          {!done && (
            <p className="mt-3 text-sm text-fg" data-testid="bulk-receive-summary">
              {toReceive.length ? `${toReceive.length} parcel${toReceive.length === 1 ? "" : "s"}, ${units} unit${units === 1 ? "" : "s"} will be received.${waitingForAnswer ? "" : condition === "DAMAGED" ? " Nothing is added to stock." : added > 0 ? ` Stock goes up by ${added}.` : " Stock stays as it is."}` : "None of these can be received in bulk."}
            </p>
          )}
          <ul className="ui-inset mt-2 max-h-80 divide-y divide-line-subtle overflow-y-auto" aria-label="Parcels">
            {rows.map((r) => (
              <li key={r.orderId} className="flex items-start justify-between gap-3 px-3 py-2 text-sm" data-testid="bulk-receive-row">
                <div className="min-w-0">
                  <p className="font-medium text-fg">{r.orderNumber ?? r.orderId}</p>
                  {r.reason && <p className="text-xs text-fg-muted">{r.reason}</p>}
                  {!r.reason && r.countedOn && <p className="text-xs text-fg-muted">Counted {formatStoreDate(r.countedOn)}</p>}
                </div>
                <Badge variant={r.action === "RECEIVED" || r.action === "RECEIVE" ? "success" : r.action === "FAILED" ? "danger" : "neutral"} className="shrink-0">
                  {r.action === "RECEIVE" ? `${r.units} unit${r.units === 1 ? "" : "s"}` : r.action === "RECEIVED" ? "Received" : r.action === "FAILED" ? "Not received" : "Left for you"}
                </Badge>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}
