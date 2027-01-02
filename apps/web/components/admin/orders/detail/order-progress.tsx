import { Check } from "lucide-react";
import { orderWaitingFor, type Order, type OrderStatus } from "@clothing-brand/shared";
import { formatStoreDateTime, orderStatusLabel } from "@/lib/format";
import { ownStatusName } from "@/lib/status";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

/** The fulfilment path an order walks, with the statuses that count as having reached each step. */
const STEPS: { label: string; reachedBy: OrderStatus[] }[] = [
  { label: "Placed", reachedBy: [] },
  { label: "Confirmed", reachedBy: ["CONFIRMED", "PROCESSING"] },
  { label: "Packed", reachedBy: ["PACKED"] },
  { label: "Shipped", reachedBy: ["SHIPPED"] },
  { label: "Delivered", reachedBy: ["DELIVERED", "PARTIALLY_DELIVERED"] },
];

/** A step's name: the store's own one for that status when it renamed it. */
const stepName = (step: (typeof STEPS)[number]) => ownStatusName(step.reachedBy[0] ?? "") ?? step.label;
const PARTLY = "PARTIALLY_DELIVERED";

const CLOSED: OrderStatus[] = ["CANCELLED", "RETURNED", "REFUNDED"];

function stepIndex(status: OrderStatus): number {
  if (status === "PENDING") return 0;
  return STEPS.findIndex((s) => s.reachedBy.includes(status));
}

/**
 * Where the order is on its way to the customer (Blueprint V2 §K3): five steps with the time each was first reached,
 * read from the status history. A closed order (cancelled, returned, refunded) shows that outcome instead of a path it
 * left. Display only — which moves are allowed is the shared state machine's call.
 */
export function OrderProgress({ order }: { order: Order }) {
  const history = [...(order.statusHistory ?? [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  if (CLOSED.includes(order.status)) {
    const closedAt = [...history].reverse().find((h) => h.status === order.status)?.createdAt;
    return (
      <div className="ui-card flex flex-wrap items-center gap-x-2 px-5 py-3.5 text-sm">
        <span className={cn("h-2 w-2 rounded-full", order.status === "RETURNED" ? "bg-danger-solid" : "bg-ink-400")} aria-hidden />
        <span className="font-semibold text-fg"><UiText>{orderStatusLabel(order.status)}</UiText></span>
        {closedAt && <span className="text-fg-muted">· {formatStoreDateTime(closedAt)}</span>}
      </div>
    );
  }

  const current = stepIndex(order.status);
  const reachedAt = (index: number): string | undefined => {
    if (index === 0) return order.createdAt;
    return history.find((h) => STEPS[index]!.reachedBy.includes(h.status))?.createdAt;
  };

  const waiting = orderWaitingFor(order);
  const currentLabel = current === 4 && order.status === "PARTIALLY_DELIVERED" ? ownStatusName(PARTLY) ?? "Partly delivered" : STEPS[current] && stepName(STEPS[current]);

  return (
    <nav aria-label="Order progress" className="ui-card px-4 py-4 sm:px-5">
      {/* All five steps on every width, each named (a phone uses the small size); the current step's time sits in one line below on a phone. */}
      <ol className="flex items-start">
        {STEPS.map((step, i) => {
          // A delivered order has finished the path: its last step is ticked, not left waiting as "current".
          const done = i < current || (i === current && order.status === "DELIVERED");
          const here = i === current && !done;
          const at = i <= current ? reachedAt(i) : undefined;
          return (
            <li key={step.label} className="relative flex flex-1 flex-col items-center text-center" aria-current={i === current ? "step" : undefined}>
              {i > 0 && (
                <span className={cn("absolute right-1/2 top-[11px] h-0.5 w-full", i <= current ? "bg-accent" : "bg-line")} aria-hidden />
              )}
              <span
                className={cn(
                  "relative z-[1] flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold",
                  done && "bg-accent text-accent-fg",
                  here && "bg-surface text-accent ring-2 ring-accent",
                  !done && !here && "bg-surface text-fg-subtle ring-1 ring-line-strong",
                )}
              >
                {done ? <Check size={13} strokeWidth={3} aria-hidden /> : i + 1}
              </span>
              <span className={cn("mt-2 text-sm max-sm:mt-1.5 max-sm:text-xs", here ? "font-semibold text-fg" : done ? "font-medium text-fg" : "text-fg-subtle")}>
                <UiText>{i === 4 && order.status === "PARTIALLY_DELIVERED" ? ownStatusName(PARTLY) ?? "Partly delivered" : stepName(step)}</UiText>
              </span>
              <span className="mt-0.5 text-xs text-fg-subtle max-sm:hidden">{at ? formatStoreDateTime(at) : " "}</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-3 flex flex-wrap items-baseline gap-x-1.5 text-sm sm:hidden" aria-hidden>
        <span className="font-semibold text-fg"><UiText>{currentLabel}</UiText></span>
        {reachedAt(current) && <span className="text-fg-muted">· {formatStoreDateTime(reachedAt(current)!)}</span>}
      </p>
      {waiting && <p className="mt-3 border-t border-line-subtle pt-3 text-sm text-fg-muted" data-testid="order-waiting">{waiting}</p>}
    </nav>
  );
}
