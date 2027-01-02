"use client";

import { useQuery } from "@tanstack/react-query";
import { formatPrice } from "@/lib/format";
import { getLineBalance, lineBalanceKey } from "@/lib/api/phone-calls";
import { UiText } from "@/components/ui/ui-text";

/**
 * The money left on the IP number, under the Calls page's live line. Hidden until the number and its password are set;
 * a warning while it is low, because calls stop without a word when it runs out.
 */
export function LineBalanceNote() {
  const { data } = useQuery({ queryKey: lineBalanceKey, queryFn: getLineBalance, refetchInterval: 10 * 60_000, staleTime: 5 * 60_000 });
  if (!data?.configured) return null;
  if (data.balance === null) {
    return (
      <p className="text-xs text-fg-muted" data-testid="line-balance">
        <UiText>Call balance couldn&apos;t be read just now.</UiText>
      </p>
    );
  }
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 text-sm" data-testid="line-balance">
      <span className="text-fg-muted"><UiText>Call balance</UiText></span>
      <span className={`font-semibold tabular-nums ${data.low ? "text-danger-fg" : "text-fg"}`}>{formatPrice(data.balance)}</span>
      {data.number && <span className="text-xs text-fg-subtle tabular-nums">{data.number}</span>}
      {data.low && <span className="text-xs text-danger-fg"><UiText>Low — top up in the IP Call BD portal or calls will stop.</UiText></span>}
    </p>
  );
}
