import { Alert } from "@/components/ui/alert";
import type { StockProblem } from "@/lib/api/stock";
import { formatPrice } from "@/lib/format";
import { UiText } from "@/components/ui/ui-text";

/** A refused or failed entry: what happened and what to do. Not enough money shows the balance against what is needed. */
export function ProblemAlert({ problem }: { problem: StockProblem }) {
  return (
    <div role="alert" data-testid="stock-problem" data-code={problem.code ?? ""}>
      <Alert variant={problem.code === "STOCK_ENTRY_IN_PROGRESS" ? "warning" : "danger"} title={problem.title}>
        {problem.funds ? (
          <>
            <dl className="mt-1 grid max-w-xs grid-cols-[auto_auto] gap-x-6 gap-y-0.5 tabular-nums">
              <dt><UiText>In the account</UiText></dt><dd className="text-right">{formatPrice(problem.funds.balance)}</dd>
              <dt><UiText>This needs</UiText></dt><dd className="text-right font-semibold">{formatPrice(problem.funds.needed)}</dd>
            </dl>
            <p className="mt-1.5"><UiText>Top it up, or pay from another account.</UiText></p>
          </>
        ) : (
          <p>{problem.detail}</p>
        )}
      </Alert>
    </div>
  );
}
