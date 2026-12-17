import { Check } from "lucide-react";
import type { Order, OrderStatus } from "@clothing-brand/shared";
import { formatStoreDateTime, orderStatusLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

/** The fulfilment path an order walks, with the statuses that count as having reached each step. */
const STEPS: { label: string; reachedBy: OrderStatus[] }[] = [
  { label: "Placed", reachedBy: [] },
  { label: "Confirmed", reachedBy: ["CONFIRMED", "PROCESSING"] },
  { label: "Packed", reachedBy: ["PACKED"] },
  { label: "Shipped", reachedBy: ["SHIPPED"] },
  { label: "Delivered", reachedBy: ["DELIVERED", "PARTIALLY_DELIVERED"] },
];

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
      <div className="flex flex-wrap items-center gap-x-2 rounded-xl border border-line bg-surface px-5 py-3.5 text-sm shadow">
        <span className={cn("h-2 w-2 rounded-full", order.status === "RETURNED" ? "bg-danger-solid" : "bg-ink-400")} aria-hidden />
        <span className="font-semibold text-fg">{orderStatusLabel(order.status)}</span>
        {closedAt && <span className="text-fg-muted">· {formatStoreDateTime(closedAt)}</span>}
      </div>
    );
  }

  const current = stepIndex(order.status);
  const reachedAt = (index: number): string | undefined => {
    if (index === 0) return order.createdAt;
    return history.find((h) => STEPS[index]!.reachedBy.includes(h.status))?.createdAt;
  };

  const currentLabel = current === 4 && order.status === "PARTIALLY_DELIVERED" ? "Partly delivered" : STEPS[current]?.label;

  return (
    <nav aria-label="Order progress" className="rounded-xl border border-line bg-surface px-4 py-4 shadow sm:px-5">
      {/* All five steps on every width: a phone shows the dots only, with the current step named in one line below. */}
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
              <span className={cn("mt-2 text-sm max-sm:sr-only", here ? "font-semibold text-fg" : done ? "font-medium text-fg" : "text-fg-subtle")}>
                {i === 4 && order.status === "PARTIALLY_DELIVERED" ? "Partly delivered" : step.label}
              </span>
              <span className="mt-0.5 text-xs text-fg-subtle max-sm:hidden">{at ? formatStoreDateTime(at) : " "}</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-3 flex flex-wrap items-baseline gap-x-1.5 text-sm sm:hidden" aria-hidden>
        <span className="font-semibold text-fg">{currentLabel}</span>
        {reachedAt(current) && <span className="text-fg-muted">· {formatStoreDateTime(reachedAt(current)!)}</span>}
        {current < STEPS.length - 1 && <span className="basis-full text-fg-subtle">Next: {STEPS[current + 1]!.label}</span>}
      </p>
    </nav>
  );
}
