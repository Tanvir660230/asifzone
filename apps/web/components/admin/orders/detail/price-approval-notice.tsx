"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { useCapability } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import { decidePriceApproval, orderPriceApproval, priceApprovalKeys } from "@/lib/api/price-approvals";
import { formatPrice } from "@/lib/format";
import { invalidateOrderQueries } from "../order-domain";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/** ERP OS W4: a staff price cut over the owner's limit waiting on this order. The order keeps its price until approved;
 * the owner (or a manager) decides right here. Nothing shows when no cut waits. */
export function PriceApprovalNotice({ orderId }: { orderId: string }) {
  const say = useUiWords();
  const queryClient = useQueryClient();
  const canDecide = useCapability("orders.approvePriceCut");
  const q = useQuery({ queryKey: priceApprovalKeys.order(orderId), queryFn: () => orderPriceApproval(orderId), staleTime: 30_000 });
  const decide = useMutation({
    mutationFn: (decision: "approve" | "reject") => decidePriceApproval(q.data!.approval!.id, decision, null),
    onSuccess: (_res, decision) => {
      invalidateOrderQueries(queryClient, orderId);
      void queryClient.invalidateQueries({ queryKey: priceApprovalKeys.all });
      toast.success(decision === "approve" ? "Approved — the new price is on the order" : "Not approved — the price stays");
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't save the decision")),
  });

  const a = q.data?.approval;
  if (!a) return null;
  const cut = Math.abs(a.requestedAdjustment);
  return (
    <Alert variant="warning" title={`Price cut waiting for the owner's OK — ${formatPrice(cut)} off`}>
      <span data-testid="price-approval-notice">
        <UiText>{`Total ${formatPrice(a.totalBefore)} → ${formatPrice(a.totalAfter)}`}</UiText>
        {a.cutPercent !== null && ` · ${say(`${a.cutPercent}% of the items`)}`}
        {a.requestedBy && ` · ${fill(say("asked by {name}"), { name: a.requestedBy })}`}
        {a.note && ` — ${a.note}`}. <UiText>The order keeps its price until approved.</UiText>
      </span>
      {canDecide && (
        <div className="mt-2.5 flex flex-wrap gap-2">
          <Button size="sm" variant="primary" onClick={() => decide.mutate("approve")} loading={decide.isPending && decide.variables === "approve"} disabled={decide.isPending} data-testid="price-approval-approve">
            <Check size={14} aria-hidden="true" /> Approve
          </Button>
          <Button size="sm" variant="outline" onClick={() => decide.mutate("reject")} loading={decide.isPending && decide.variables === "reject"} disabled={decide.isPending} data-testid="price-approval-reject">
            <X size={14} aria-hidden="true" /> Don&apos;t approve
          </Button>
        </div>
      )}
    </Alert>
  );
}
