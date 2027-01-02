"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Delete, Grid3x3, Phone, RotateCcw } from "lucide-react";
import { PHONE_CALL_RESULT_LABELS, dialableNumber, isBdMobileLocal, phoneSearchDigits, type PhoneCallResult } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/search-input";
import { Skeleton } from "@/components/ui/skeleton";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { findToCall, getCallLog, lookupCaller } from "@/lib/api/phone-calls";
import { groupPhone } from "@/components/ui/phone-readback";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { itemsInShort } from "@/lib/admin/call-items";
import type { CallOptions } from "./softphone-provider";
import { UiText, useUiWords } from "@/components/ui/ui-text";


const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "+", "0", "⌫"];

interface Person {
  phone: string;
  name: string | null;
  orderId?: string;
  orderNumber?: string | null;
  items: string[];
  last: { startedAt: string; direction: "OUT" | "IN"; result: PhoneCallResult } | null;
}

function lastCallText(last: NonNullable<Person["last"]>, t: (phrase: string) => string): string {
  const what = last.direction === "IN" ? (last.result === "ANSWERED" ? "They called" : "Missed call") : PHONE_CALL_RESULT_LABELS[last.result];
  return `${t(what)} ${t(timeAgo(last.startedAt))}`;
}

function PersonRow({ person, busy, onCall }: { person: Person; busy: boolean; onCall: (p: Person) => void }) {
  const t = useUiWords();
  const title = person.name ?? groupPhone(person.phone);
  const items = itemsInShort(person.items);
  // Didn't pick up last time: the button says it is a second try.
  const again = person.last?.direction === "OUT" && person.last.result !== "ANSWERED";
  const Icon = again ? RotateCcw : Phone;
  return (
    <li className="flex items-center gap-3 py-2.5" data-testid="call-person">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-fg">{title}</p>
        {items && <p className="line-clamp-2 text-sm text-fg">{items}</p>}
        <p className="truncate text-xs text-fg-muted">
          {person.name && <span className="tabular-nums">{groupPhone(person.phone)}</span>}
          {person.name && person.last && ", "}
          {person.last ? <span className={cn(again && "text-warning-fg")}>{lastCallText(person.last, t)}</span> : !person.name && t("Not a customer yet")}
        </p>
      </div>
      <Button
        size="icon"
        className="h-11 w-11 shrink-0 rounded-full bg-success-solid hover:brightness-95"
        disabled={busy}
        onClick={() => onCall(person)}
        aria-label={`${t(again ? "Call again" : "Call")} ${title}`}
        title={t(again ? "Call again" : "Call")}
      >
        <Icon size={18} aria-hidden="true" />
      </Button>
    </li>
  );
}

/**
 * Who to call: your last calls with a button to ring each again, or anyone found by name, number or order number.
 * Every row says what they ordered. A number nobody ordered with can be typed or pasted in any form and called too.
 */
export function CallFinder({ initial = "", recentCount, busy, autoFocus, onCall }: { initial?: string; recentCount: number; busy: boolean; autoFocus?: boolean; onCall: (number: string, options: CallOptions) => void }) {
  const t = useUiWords();
  const [value, setValue] = useState(initial);
  const [keypad, setKeypad] = useState(false);
  const typed = value.trim();
  const settled = useDebouncedValue(typed, 250);
  const searching = typed.length >= 2;

  // A whole number: it can be called whether or not anyone ordered with it.
  const dialled = phoneSearchDigits(typed).length > 0 ? dialableNumber(typed) : null;
  const number = dialled && (isBdMobileLocal(dialled) || (!dialled.startsWith("01") && dialled.length >= 5)) ? dialled : null;

  const recent = useQuery({ queryKey: ["phone-calls-recent-mine"], queryFn: () => getCallLog({ admin: "me" }, undefined, 30), staleTime: 10_000, refetchOnMount: "always" });
  const found = useQuery({
    queryKey: ["phone-calls-find", settled],
    queryFn: ({ signal }) => findToCall(settled, { signal }),
    enabled: settled.length >= 2,
    staleTime: 30_000,
  });
  const who = useQuery({
    queryKey: ["phone-lookup", number],
    queryFn: () => lookupCaller(number!),
    enabled: Boolean(number) && settled === typed && found.isSuccess && found.data.items.length === 0,
    staleTime: 60_000,
  });

  const recents = useMemo<Person[]>(() => {
    const seen = new Set<string>();
    return (recent.data?.items ?? [])
      .filter((c) => !seen.has(c.phone) && Boolean(seen.add(c.phone)))
      .slice(0, recentCount)
      .map((c) => ({ phone: c.phone, name: c.customerName, orderId: c.orderId ?? undefined, orderNumber: c.orderNumber, items: c.items, last: { startedAt: c.startedAt, direction: c.direction, result: c.result } }));
  }, [recent.data, recentCount]);

  const waiting = searching && (settled !== typed || found.isPending);
  const results: Person[] = searching && !waiting ? (found.data?.items ?? []).map((p) => ({ phone: p.phone, name: p.customerName, orderId: p.orderId, orderNumber: p.orderNumber, items: p.items, last: p.lastCall })) : [];
  const unknown: Person | null =
    number && !results.some((r) => r.phone === number)
      ? { phone: number, name: who.data?.phone === number ? (who.data.contact?.name ?? who.data.customerName) : null, items: [], last: null }
      : null;
  const rows = searching ? (unknown ? [unknown, ...results] : results) : recents;

  const call = (p: Person) => onCall(p.phone, { name: p.name ?? undefined, orderId: p.orderId });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        // Enter calls only when it is certain who: a whole number was typed.
        const exact = rows.find((r) => r.phone === number);
        if (exact && !busy) call(exact);
      }}
    >
      <div className="flex items-center gap-2">
        <SearchInput
          value={value}
          onChange={setValue}
          autoFocus={autoFocus}
          autoComplete="off"
          enterKeyHint={number ? "go" : "search"}
          placeholder={t("Name, number or order")}
          aria-label={t("Who to call")}
          wrapperClassName="min-w-0 flex-1"
          className="!h-11"
          data-testid="dial-pad-input"
        />
        <Button
          variant="outline"
          size="icon"
          className="h-11 w-11 shrink-0 aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-surface"
          onClick={() => setKeypad((k) => !k)}
          aria-pressed={keypad}
          aria-label={t("Keypad")}
          title={t("Keypad")}
        >
          <Grid3x3 size={17} aria-hidden="true" />
        </Button>
      </div>

      {keypad && (
        <div className="mt-3 grid grid-cols-3 gap-1.5" role="group" aria-label={t("Keypad")}>
          {KEYS.map((k) => (
            <Button
              key={k}
              variant="outline"
              className="h-11 text-base tabular-nums"
              onClick={() => setValue((v) => (k === "⌫" ? v.slice(0, -1) : v + k))}
              aria-label={k === "⌫" ? t("Delete last digit") : k}
            >
              {k === "⌫" ? <Delete size={18} aria-hidden="true" /> : k}
            </Button>
          ))}
        </div>
      )}

      <div className="mt-3" aria-live="polite" aria-busy={waiting || recent.isPending}>
        {!searching && rows.length > 0 && <p className="text-xs font-medium text-fg-muted"><UiText>Your last calls</UiText></p>}
        {(waiting && !unknown) || (!searching && recent.isPending) ? (
          <div className="space-y-2 pt-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : rows.length > 0 ? (
          <ul className="divide-y divide-line-subtle">
            {rows.map((p) => (
              <PersonRow key={p.phone} person={p} busy={busy} onCall={call} />
            ))}
          </ul>
        ) : (
          <p className="py-3 text-sm text-fg-muted">
            <UiText>{(searching ? found.isError : recent.isError)
              ? "Couldn't load this. Check the internet and try again."
              : searching
                ? "Nobody matches. Try part of the name or the number."
                : "People you call show here, ready to call again."}</UiText>
          </p>
        )}
      </div>
    </form>
  );
}
