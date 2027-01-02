"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { formatVariantLabel, type BulkReceiveRow } from "@clothing-brand/shared";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SegmentedControl } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { CountedSinceQuestion } from "@/components/admin/parcel-scans/counted-since-question";
import { getErrorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { bulkReceiveParcels } from "@/lib/api/parcel-scans";
import { settleIdempotencyKey } from "@/lib/idempotency";
import { invalidateOrderQueries } from "./order-domain";
import { UiText } from "@/components/ui/ui-text";

type Condition = "GOOD" | "DAMAGED";

/** "These came back": many returned parcels received at once, the customer kept nothing, all in one condition. The
 * preview (the server's own decision, nothing changed) shows which parcels will be received and which are left for a
 * person, and why; confirming receives each through the scanner's receive. */
export function BulkReceiveDialog({ open, orderIds, onClose, onDone }: { open: boolean; orderIds: string[]; onClose: () => void; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [condition, setCondition] = useState<Condition>("GOOD");
  const [rows, setRows] = useState<BulkReceiveRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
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
  }, [open, idsKey, condition, attempt]);

  const toReceive = rows?.filter((r) => r.action === "RECEIVE") ?? [];
  const units = toReceive.reduce((s, r) => s + r.units, 0);
  // Counted on the shelf after they were scanned back: a person says whether that count had them.
  const counted = toReceive.filter((r) => r.countedOn);
  const countedAt = counted.reduce<string | null>((latest, r) => (!latest || r.countedOn! > latest ? r.countedOn : latest), null);
  const countedUnits = counted.reduce((s, r) => s + r.countedUnits, 0);
  const added = condition === "DAMAGED" ? 0 : units - (alreadyCounted ? countedUnits : 0);
  const waitingForAnswer = counted.length > 0 && alreadyCounted === null;

  // The result starts at the top, where a parcel that wasn't finished is listed first.
  const topRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done) topRef.current?.scrollIntoView({ block: "start" });
  }, [done]);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const result = await bulkReceiveParcels({ orderIds: toReceive.map((r) => r.orderId), condition, ...(counted.length && alreadyCounted !== null ? { alreadyCounted } : {}), dryRun: false });
      settleIdempotencyKey("parcel-receive-bulk");
      setRows([...left, ...result.rows]); // the ones left for a person stay on the list
      setDone(true);
      invalidateOrderQueries(queryClient);
      onDone();
    } catch (e) {
      setError(getErrorMessage(e, "Couldn't receive these parcels"));
    } finally {
      setBusy(false);
    }
  }

  const received = rows?.filter((r) => r.action === "RECEIVED") ?? [];
  const failed = rows?.filter((r) => r.action === "FAILED") ?? [];
  const left = rows?.filter((r) => r.action === "SKIP") ?? [];
  const wentIn = received.reduce((s, r) => s + r.units - (alreadyCounted ? r.countedUnits : 0), 0);
  const result = condition === "DAMAGED" ? "Written off, nothing was added to stock." : wentIn > 0 ? `Stock went up by\u00a0${wentIn}.` : "Stock stayed as it was.";
  // Every piece is covered by the question: the picked answer already says what happens to stock.
  const answerSaysIt = counted.length > 0 && countedUnits === units && !waitingForAnswer;
  const effect = condition === "DAMAGED" ? "Written off, nothing is added to stock." : added > 0 ? `Stock goes up by ${added}.` : "Stock stays as it is.";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={done ? "Returned parcels" : "Finish returned parcels"}
      description={done ? received.length ? `${failed.length ? `${received.length} of ${countLabel(received.length + failed.length, "parcel")}` : countLabel(received.length, "parcel")} finished. ${result}` : "No parcel was finished." : "The customer kept nothing."}
      footer={
        done ? (
          <Button onClick={onClose} className="max-sm:min-h-[44px]">Done</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} className="max-sm:min-h-[44px]">
              Cancel
            </Button>
            <Button onClick={confirm} loading={busy} disabled={!toReceive.length || waitingForAnswer} className="max-sm:min-h-[48px]" data-testid="bulk-receive-confirm">
              {!rows ? "Finish" : toReceive.length ? `Finish ${countLabel(toReceive.length, "parcel")}` : "Nothing to finish"}
            </Button>
          </>
        )
      }
    >
      <div ref={topRef} className="scroll-mt-5 space-y-4">
        {!done && (
          <SegmentedControl
            aria-label="Condition"
            size="md"
            className="max-sm:w-full max-sm:[&>button]:min-h-[40px] max-sm:[&>button]:flex-1 max-sm:[&>button]:px-2"
            value={condition}
            onChange={(v) => setCondition(v as Condition)}
            options={[
              { value: "GOOD", label: "All good" },
              { value: "DAMAGED", label: "All damaged" },
            ]}
          />
        )}
        {error && (
          <Alert
            variant="danger"
            title={rows ? "The parcels weren't finished" : "The parcels couldn't be checked"}
            action={rows ? undefined : <Button size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}
          >
            {error}
          </Alert>
        )}
        {!rows && !error && (
          <div className="space-y-2" role="status">
            <span className="sr-only">Checking each parcel…</span>
            {orderIds.slice(0, 3).map((id) => (
              <Skeleton key={id} className="h-14 w-full rounded-lg" />
            ))}
          </div>
        )}
        {rows && (
          <>
            {!done && countedAt && <CountedSinceQuestion at={countedAt} parcels={counted.length} units={countedUnits} value={alreadyCounted} onChange={setAlreadyCounted} />}
            {!done && !answerSaysIt && (
              <p className="text-sm text-fg" aria-live="polite" data-testid="bulk-receive-summary">
                {!toReceive.length ? "None of these can be finished together." : waitingForAnswer ? "Answer the question above to continue." : effect}
              </p>
            )}
            <ParcelGroup title="Not finished" rows={failed} openable />
            <ParcelGroup title="Check on their own" rows={left} openable />
            <ParcelGroup title={done ? "Finished" : "Ready to finish"} rows={done ? received : toReceive} markCounted={!done && counted.length < toReceive.length} />
          </>
        )}
      </div>
    </Modal>
  );
}

/** One outcome's parcels. What a person must act on comes first and opens its order (in a new tab: the dialog's answers
 * stay); each row names the customer and the pieces, so a parcel in hand can be matched by eye. `markCounted`: only some of
 * them are the ones the stock-count question is about, so those say so. */
function ParcelGroup({ title, rows, openable = false, markCounted = false }: { title: string; rows: BulkReceiveRow[]; openable?: boolean; markCounted?: boolean }) {
  const titleId = useId();
  if (!rows.length) return null;
  return (
    <section aria-labelledby={titleId}>
      <h3 id={titleId} className="text-xs font-semibold text-fg-muted">
        {title} <span className="tabular-nums">({rows.length})</span>
      </h3>
      <ul className="ui-inset mt-1.5 divide-y divide-line-subtle">
        {rows.map((r) => (
          <li key={r.orderId} className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-sm" data-testid="bulk-receive-row" data-action={r.action}>
            <div className="min-w-0">
              {r.items.length > 0 ? (
                r.items.map((item, i) => (
                  <p key={i} className="break-words font-medium text-fg">
                    {[item.name, formatVariantLabel(item.size, item.color)].filter(Boolean).join(" · ")}
                    {item.units > 1 && <span className="tabular-nums"> × {item.units}</span>}
                  </p>
                ))
              ) : (
                <p className="font-medium text-fg">{r.orderNumber ?? "Unknown order"}</p>
              )}
              {r.items.length > 0 && (
                <p className="mt-0.5 break-words text-xs text-fg-muted">
                  {r.customerName} · <span className="whitespace-nowrap">{r.orderNumber}</span>
                </p>
              )}
              {markCounted && r.countedOn && <p className="mt-0.5 text-xs text-fg">In the stock count question above</p>}
              {r.reason && <p className={cn("mt-1 text-xs", r.action === "FAILED" ? "text-danger-fg" : "text-warning-fg")}>{r.reason}</p>}
            </div>
            {openable && r.orderNumber && (
              <Link href={`/admin/orders/${r.orderId}`} target="_blank" aria-label={`Open order ${r.orderNumber} in a new tab`} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "shrink-0 max-sm:min-h-[44px]")}>
                <UiText>Open</UiText>
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
