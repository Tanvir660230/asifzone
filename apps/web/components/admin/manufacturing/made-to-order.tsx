"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Scissors } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { RecordSection } from "@/components/admin/patterns/record-page";
import { MO_STATUS_LABEL } from "@/components/admin/manufacturing/status";
import { useCapabilities } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import { getStoreCapabilities } from "@/lib/api/admin-home";
import * as mfg from "@/lib/api/manufacturing";
import type { OrderMakeStatus } from "@/lib/api/manufacturing";
import { UiText, useUiWords } from "@/components/ui/ui-text";

/**
 * ERP OS W5 P4: an order's lines made to order. Shown only on a store with production, while the order is still being
 * made up. Planning only — stock, packing and courier booking are unchanged.
 */
export function useOrderMakeStatus(orderId: string, enabled: boolean) {
  const { can } = useCapabilities();
  const store = useQuery({ queryKey: ["admin", "store-capabilities"], queryFn: getStoreCapabilities, staleTime: 10 * 60_000, enabled });
  const on = enabled && can("manufacturing.view") && store.data?.production === true;
  const q = useQuery({ queryKey: mfg.demandKeys.order(orderId), queryFn: () => mfg.getOrderMakeStatus(orderId), enabled: on, staleTime: 30_000 });
  return { on, lines: new Map((q.data?.lines ?? []).map((l) => [l.orderItemId, l])), canMake: can("manufacturing.manage") };
}

export function MakeLine({ orderId, line, canMake }: { orderId: string; line: OrderMakeStatus["lines"][number]; canMake: boolean }) {
  const say = useUiWords();
  const [open, setOpen] = useState(false);
  if (line.demand) {
    const d = line.demand;
    return (
      <Link href={`/admin/manufacturing/production-orders/${d.productionOrderId}`} className="mt-1 inline-block" data-testid="order-item-make">
        <Badge variant={d.ready ? "success" : "info"}>{d.ready ? `${say("Made — ready to pack")} · ${d.number}` : `${say("Being made")} · ${d.number} · ${say(MO_STATUS_LABEL[d.status])}`}</Badge>
      </Link>
    );
  }
  if (!line.producible || !canMake) return null;
  return (
    <>
      <Button size="sm" variant="ghost" className="mt-1 -ml-2" onClick={() => setOpen(true)} data-testid="order-item-make-it"><Scissors className="h-4 w-4" aria-hidden="true" /> Make it</Button>
      {open && <MakeModal orderId={orderId} line={line} onClose={() => setOpen(false)} />}
    </>
  );
}

function MakeModal({ orderId, line, onClose }: { orderId: string; line: OrderMakeStatus["lines"][number]; onClose: () => void }) {
  const say = useUiWords();
  const queryClient = useQueryClient();
  const [choice, setChoice] = useState<string>(line.openRuns[0]?.id ?? "NEW");
  const make = useMutation({
    mutationFn: () => mfg.makeOrderItem(orderId, line.orderItemId, choice === "NEW" ? null : choice),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: mfg.demandKeys.order(orderId) }); void queryClient.invalidateQueries({ queryKey: mfg.openDemandsKey }); toast.success(choice === "NEW" ? "A draft run was started for it" : "Added to the run"); onClose(); },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't add it to production")),
  });
  return (
    <Modal open onClose={onClose} title="Make it" description="Tie this line to the production run that makes it. Stock and packing don't change." footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={make.isPending} onClick={() => make.mutate()} data-testid="make-save">Save</Button></>}>
      <fieldset className="space-y-2">
        <legend className="sr-only"><UiText>Run</UiText></legend>
        {line.openRuns.map((r) => (
          <label key={r.id} className="ui-inset flex cursor-pointer items-center gap-3 px-3 py-2.5">
            <input type="radio" name="run" value={r.id} checked={choice === r.id} onChange={() => setChoice(r.id)} />
            <span className="min-w-0 flex-1 text-sm"><span className="font-medium text-fg">{r.number}</span> <span className="text-fg-muted">· {say(MO_STATUS_LABEL[r.status])}{r.producer ? ` · ${r.producer}` : ""}</span></span>
          </label>
        ))}
        <label className="ui-inset flex cursor-pointer items-center gap-3 px-3 py-2.5">
          <input type="radio" name="run" value="NEW" checked={choice === "NEW"} onChange={() => setChoice("NEW")} data-testid="make-new-run" />
          <span className="text-sm font-medium text-fg"><UiText>Start a new run for it</UiText></span>
        </label>
      </fieldset>
    </Modal>
  );
}

/** The run page: the customer orders waiting for its pieces, first come first served. */
export function RunDemands({ runId, canManage }: { runId: string; canManage: boolean }) {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: mfg.demandKeys.run(runId), queryFn: () => mfg.getRunDemands(runId) });
  const [releasing, setReleasing] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const release = useMutation({
    mutationFn: () => mfg.releaseDemand(releasing!, reason.trim()),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: mfg.demandKeys.run(runId) }); void queryClient.invalidateQueries({ queryKey: mfg.openDemandsKey }); setReleasing(null); setReason(""); toast.success("Released"); },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't release it")),
  });
  if (q.isLoading) return <Skeleton className="h-16 w-full" />;
  if (q.isError) return <Alert variant="danger" loadFailed title="Waiting orders couldn't be loaded" action={<Button size="sm" variant="outline" onClick={() => q.refetch()}>Retry</Button>} />;
  if (!q.data?.demands.length) return null;
  return (
    <RecordSection title="Orders waiting for these pieces" description="First come, first served as pieces are accepted." data-testid="run-demands">
      <Card className="overflow-hidden p-0">
        <ul>
          {q.data.demands.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line-subtle px-4 py-3 first:border-t-0">
              <span className="min-w-0 flex-1 basis-56 text-sm">
                {d.order ? <Link href={`/admin/orders/${d.order.id}`} className="block font-medium text-fg underline-offset-4 hover:underline">{d.order.number}</Link> : "—"}
                <span className="block text-fg-muted">{d.order?.customerName} · <UiText>{d.quantity} pcs</UiText>{d.label ? ` · ${d.label}` : ""}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <Badge variant={d.ready ? "success" : "neutral"}><UiText>{d.ready ? "Ready" : "Waiting"}</UiText></Badge>
                {canManage && <Button size="sm" variant="ghost" onClick={() => setReleasing(d.id)}>Release</Button>}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      {releasing && (
        <Modal open onClose={() => setReleasing(null)} title="Release this order?" description="The run keeps its plan; the order no longer waits for it." footer={<><Button variant="outline" onClick={() => setReleasing(null)}>Cancel</Button><Button loading={release.isPending} disabled={reason.trim().length < 3} onClick={() => release.mutate()}>Release</Button></>}>
          <Field htmlFor="release-reason" label="Why" required><Input id="release-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. customer cancelled" /></Field>
        </Modal>
      )}
    </RecordSection>
  );
}
