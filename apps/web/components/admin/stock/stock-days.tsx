"use client";

import { useState } from "react";
import { addDays } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Table } from "@/components/ui/table";
import type { StockGlanceDay } from "@/lib/api/stock-smart";
import { formatBookDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { num } from "./stock-shared";
import { UiText } from "@/components/ui/ui-text";

/**
 * What moved each day (owner: "what came in yesterday, how many went?"). Came in − sold + back ± counts takes one night's
 * figure to the next; Sent is what left with the courier that day (those pieces left the count when they were ordered).
 */

const FIRST = 7;
const signed = (n: number) => (n === 0 ? "–" : n > 0 ? `+${num(n)}` : `−${num(-n)}`);

export function StockDays({ days, today }: { days: StockGlanceDay[]; today: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? days : days.slice(0, FIRST);
  const name = (d: string) => (d === today ? "Today" : d === addDays(today, -1) ? "Yesterday" : formatBookDate(d).replace(/ \d{4}$/, ""));
  const other = shown.some((d) => d.other !== 0);
  const head = "px-1 pb-2 text-right text-xs font-medium text-fg-muted";
  const cell = "px-1 py-2.5 text-right text-sm tabular-nums";
  return (
    <section aria-labelledby="stock-days" className="space-y-3" data-testid="stock-days">
      <div>
        <h2 id="stock-days" className="ui-heading"><UiText>Day by day</UiText></h2>
        <p className="text-sm text-fg-muted"><UiText>Pieces in and out, and how many were free to sell that night.</UiText></p>
      </div>
      <div className="ui-card p-3" data-no-stack>
        <Table>
          <thead>
            <tr>
              <th scope="col" className={cn(head, "text-left")}><UiText>Day</UiText></th>
              <th scope="col" className={head}><UiText>In</UiText></th>
              <th scope="col" className={head}><UiText>Sold</UiText></th>
              <th scope="col" className={head}>Back</th>
              {other && <th scope="col" className={head} title="Counts, damage and other corrections"><UiText>Count</UiText></th>}
              <th scope="col" className={head} title="Left with the courier that day"><UiText>Sent</UiText></th>
              <th scope="col" className={head}><UiText>Left</UiText></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle border-t border-line-subtle">
            {shown.map((d) => (
              <tr key={d.date} data-testid="stock-day">
                <th scope="row" className="whitespace-nowrap py-2.5 pr-1 text-left text-sm font-medium text-fg"><UiText>{name(d.date)}</UiText></th>
                <td className={cn(cell, d.cameIn > 0 ? "text-success-fg" : "text-fg-subtle")}>{signed(d.cameIn)}</td>
                <td className={cn(cell, d.sold ? "text-fg" : "text-fg-subtle")}>{signed(-d.sold)}</td>
                <td className={cn(cell, d.back > 0 ? "text-success-fg" : "text-fg-subtle")}>{signed(d.back)}</td>
                {other && <td className={cn(cell, d.other ? "text-warning-fg" : "text-fg-subtle")}>{signed(d.other)}</td>}
                <td className={cn(cell, "text-fg-muted")}>{d.sent ? num(d.sent) : "–"}</td>
                <td className={cn(cell, "font-semibold", d.left < 0 ? "text-danger-fg" : "text-fg")}>{d.left < 0 ? `−${num(-d.left)}` : num(d.left)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
        {days.length > FIRST && <Button variant="ghost" size="sm" className="mt-1 w-full" onClick={() => setAll((v) => !v)} aria-expanded={all}>{all ? "Show 7 days" : `Show ${days.length} days`}</Button>}
      </div>
    </section>
  );
}
