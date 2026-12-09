"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Delete, Phone, PhoneIncoming, PhoneOutgoing, X } from "lucide-react";
import { dialableNumber, isBdMobileLocal, toAsciiDigits } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { getCallLog, lookupCaller } from "@/lib/api/phone-calls";
import { cn } from "@/lib/utils";
import type { CallOptions } from "./softphone-provider";

const KEYS: Array<[string, string]> = [
  ["1", ""],
  ["2", "ABC"],
  ["3", "DEF"],
  ["4", "GHI"],
  ["5", "JKL"],
  ["6", "MNO"],
  ["7", "PQRS"],
  ["8", "TUV"],
  ["9", "WXYZ"],
  ["+", ""],
  ["0", ""],
  ["⌫", ""],
];

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** Digits and a leading +: pasted spaces, dashes and Bangla digits fold in. */
function onlyDialChars(raw: string): string {
  const d = toAsciiDigits(raw).replace(/[^\d+]/g, "");
  return d.startsWith("+") ? `+${d.slice(1).replace(/\+/g, "")}` : d.replace(/\+/g, "");
}

/** "01711000000" → "01711-000000" while typing, so eleven digits read at a glance. */
function grouped(raw: string): string {
  const d = raw.replace(/[^\d+]/g, "");
  if (/^01\d{3,}$/.test(d)) return `${d.slice(0, 5)}-${d.slice(5)}`;
  return d;
}

interface DialPadProps {
  open: boolean;
  initialNumber?: string;
  onClose: () => void;
  onCall: (number: string, options: CallOptions) => void;
}

/**
 * Call any number (2026-12-09): type it, paste it (any format — +880, spaces, Bangla digits) or tap the keys, see who it
 * is before calling, or pick one of your recent calls. Opened from the Phone menu in the toolbar and the Calls page.
 */
export function DialPad({ open, initialNumber = "", onClose, onCall }: DialPadProps) {
  const [value, setValue] = useState(initialNumber);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) setValue(onlyDialChars(initialNumber));
  }, [open, initialNumber]);

  const number = dialableNumber(value);
  const complete = Boolean(number && (isBdMobileLocal(number) || number.length >= 5));
  const lookupFor = useDebounced(number && isBdMobileLocal(number) ? number : "", 250);
  const who = useQuery({ queryKey: ["phone-lookup", lookupFor], queryFn: () => lookupCaller(lookupFor), enabled: open && Boolean(lookupFor), staleTime: 60_000 });
  const recent = useQuery({ queryKey: ["phone-calls-recent-mine"], queryFn: () => getCallLog({ admin: "me" }, undefined, 20), enabled: open, staleTime: 30_000 });

  const recents = useMemo(() => {
    const seen = new Set<string>();
    return (recent.data?.items ?? [])
      .filter((c) => {
        if (seen.has(c.phone)) return false;
        seen.add(c.phone);
        return true;
      })
      .slice(0, 5);
  }, [recent.data]);

  const name = who.data && lookupFor === number ? (who.data.contact?.name ?? who.data.customerName) : null;

  const press = (key: string) => {
    if (key === "⌫") setValue((v) => v.slice(0, -1));
    else setValue((v) => (key === "+" && v.length > 0 ? v : v + key));
    inputRef.current?.focus({ preventScroll: true });
  };

  const submit = () => {
    if (!number || !complete) return;
    onCall(number, { name: name ?? undefined, orderId: who.data && lookupFor === number ? (who.data.reason.orderId ?? who.data.lastOrder?.id) : undefined });
  };

  return (
    <Modal open={open} onClose={onClose} title="Call a number" widthClassName="max-w-sm">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="space-y-4"
      >
        <div>
          <div className="flex items-center gap-2 border-b border-line pb-2 focus-within:border-accent">
            <input
              ref={inputRef}
              autoFocus
              type="tel"
              inputMode="tel"
              autoComplete="off"
              aria-label="Phone number"
              placeholder="01XXX-XXXXXX"
              value={grouped(value)}
              onChange={(e) => setValue(onlyDialChars(e.target.value))}
              className="min-w-0 flex-1 bg-transparent text-center text-2xl font-semibold tabular-nums tracking-wide text-fg outline-none placeholder:text-fg-subtle placeholder:font-normal"
              data-testid="dial-pad-input"
            />
            {value && (
              <button type="button" onClick={() => setValue("")} className="rounded-full p-1.5 text-fg-subtle hover:bg-ink-900/[0.05] hover:text-fg" aria-label="Clear">
                <X size={18} />
              </button>
            )}
          </div>
          <p className="mt-1.5 min-h-5 text-center text-sm text-fg-muted" aria-live="polite">
            {!value
              ? "Type, paste or tap a number"
              : !number
                ? "That isn't a phone number"
                : lookupFor && lookupFor === number
                  ? who.isLoading
                    ? "Looking it up…"
                    : name
                      ? <span className="font-medium text-fg">{name}</span>
                      : who.data
                        ? "Not a customer yet"
                        : ""
                  : number.startsWith("01") && number.length < 11
                    ? `${11 - number.length} more digit${11 - number.length === 1 ? "" : "s"}`
                    : ""}
            {name && who.data && who.data.orderCount > 0 && <span className="text-fg-muted"> · {who.data.orderCount} order{who.data.orderCount === 1 ? "" : "s"}</span>}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Keypad">
          {KEYS.map(([key, letters]) => (
            <button
              key={key}
              type="button"
              onClick={() => press(key)}
              aria-label={key === "⌫" ? "Delete last digit" : key}
              className={cn(
                "flex h-14 flex-col items-center justify-center rounded-2xl bg-ink-900/[0.04] text-xl font-medium tabular-nums text-fg transition-colors duration-fast active:bg-ink-900/[0.12] hover:bg-ink-900/[0.07]",
                key === "⌫" && "text-fg-muted",
              )}
            >
              {key === "⌫" ? <Delete size={20} aria-hidden="true" /> : key}
              {letters && <span className="text-2xs font-medium tracking-wider text-fg-subtle">{letters}</span>}
            </button>
          ))}
        </div>

        <Button type="submit" disabled={!complete} className="h-12 w-full rounded-full bg-success-600 text-base hover:bg-success-700" data-testid="dial-pad-call">
          <Phone size={18} aria-hidden="true" /> Call
        </Button>

        {recents.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-medium text-fg-subtle">Your recent calls</p>
            <ul className="-mx-2">
              {recents.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setValue(c.phone)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-ink-900/[0.04]"
                  >
                    {c.direction === "IN" ? <PhoneIncoming size={14} className="shrink-0 text-fg-subtle" aria-label="Incoming" /> : <PhoneOutgoing size={14} className="shrink-0 text-fg-subtle" aria-label="Outgoing" />}
                    <span className="min-w-0 flex-1 truncate text-fg">{c.customerName ?? c.phone}</span>
                    {c.customerName && <span className="shrink-0 tabular-nums text-fg-muted">{c.phone}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </form>
    </Modal>
  );
}
