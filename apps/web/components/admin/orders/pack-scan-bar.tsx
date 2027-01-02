"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, Check, CheckCircle2, CircleAlert, ScanLine, X, XCircle } from "lucide-react";
import type { PackItemLine, PackScanResponse, ParcelScanResult } from "@clothing-brand/shared";
import { Switch } from "@/components/ui/switch";
import { packLineName, tallyPack } from "@/lib/pack-check";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CameraScanner, type CameraFeedback } from "@/components/admin/parcel-scans/camera-scanner";
import { useScannerSound, type ScannerTone } from "@/components/admin/parcel-scans/scanner-sound";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import { getErrorMessage } from "@/lib/api-client";
import { isSameLabelReread, type LastRead } from "@/lib/scan-reread";
import { orderStatusLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { invalidateOrderQueries } from "./order-domain";
import { UiText } from "@/components/ui/ui-text";

type Line = PackScanResponse & { id: number; undone?: boolean };

/** Two-scan pack: the parcel whose label was scanned, waiting for its pieces. */
interface OpenParcel {
  code: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  items: PackItemLine[];
  /** The stickers scanned so far, in order. */
  scanned: string[];
}

/** Check items is a per-device habit (a packing table with stickers on every piece), so it lives in this browser. */
const CHECK_KEY = "pack-scan:check-items";

/** What the camera's answer strip shows for each pack-scan result. */
const CAMERA_TONE: Record<ParcelScanResult, CameraFeedback["tone"]> = { ACCEPTED: "ok", ALREADY_PROCESSED: "warn", DUPLICATE: "warn", INVALID: "error", INELIGIBLE: "error" };

const TONE: Record<ParcelScanResult, { sound: ScannerTone; icon: typeof CheckCircle2; className: string }> = {
  ACCEPTED: { sound: "scan", icon: CheckCircle2, className: "text-success-fg" },
  ALREADY_PROCESSED: { sound: "duplicate", icon: CircleAlert, className: "text-warning-fg" },
  DUPLICATE: { sound: "duplicate", icon: CircleAlert, className: "text-warning-fg" },
  INVALID: { sound: "unknown", icon: XCircle, className: "text-danger-fg" },
  INELIGIBLE: { sound: "invalid", icon: XCircle, className: "text-danger-fg" },
};

/**
 * Pack scan, on the To pack view: a USB scanner types the label's code and Enter, and that order becomes Packed (the API
 * moves only a confirmed / processing order; everything else gets a plain answer). Focus stays in the box so the packer
 * can scan parcel after parcel; the last few answers stay listed, each packed one with an Undo. On a phone, Camera
 * scans the labels with the phone (the shared camera scanner), answering each one inside the camera view.
 *
 * Check items (print & packing phase 4): the label scan opens the parcel and lists what goes in; each piece's sticker is
 * scanned next, and the order is packed only when they are exactly its items. A wrong piece is flagged at once, with
 * "Send this instead" when the price is the same (an order change, logged) — otherwise put it back.
 *
 * A label scanned again moments later is the same label (quiet); an order already packed scanned later is a second copy
 * of its label, maybe on a second packet: that stops the scan (scan-reread.ts).
 */
export function PackScanBar() {
  const queryClient = useQueryClient();
  const { play } = useScannerSound();
  const inputRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const seq = useRef(0);
  const [camera, setCamera] = useState(false);
  const [feedback, setFeedback] = useState<CameraFeedback | null>(null);
  const packed = lines.filter((l) => l.result === "ACCEPTED" && !l.undone).length;
  const [checkItems, setCheckItems] = useState(false);
  const [parcel, setParcel] = useState<OpenParcel | null>(null);
  const [swapError, setSwapError] = useState<string | null>(null);
  const lastReadRef = useRef<LastRead | null>(null);

  /** Notes this read of an order; true when it is the same label read again a moment ago. */
  function sameLabel(orderId: string | undefined, at: number) {
    if (!orderId) return false;
    const reread = isSameLabelReread(lastReadRef.current, orderId, at);
    lastReadRef.current = { orderId, at };
    return reread;
  }

  function secondLabel(message: string) {
    play("invalid");
    setFeedback({ tone: "error", text: `${message}. A second copy of the label? Don't stick it on another packet — tear it up.`, stop: true });
  }

  useEffect(() => {
    try {
      setCheckItems(localStorage.getItem(CHECK_KEY) === "1");
    } catch {
      /* private mode: stays off */
    }
  }, []);

  function toggleCheck(on: boolean) {
    setCheckItems(on);
    setParcel(null);
    try {
      localStorage.setItem(CHECK_KEY, on ? "1" : "0");
    } catch {
      /* not remembered */
    }
    inputRef.current?.focus();
  }

  const addLine = (line: Omit<Line, "id">) => setLines((prev) => [{ ...line, id: ++seq.current }, ...prev].slice(0, 5));

  async function openParcel(value: string) {
    const at = Date.now();
    const res = await adminOrdersApi.checkPack(value);
    const reread = sameLabel(res.orderId, at);
    if (!res.ok && reread) return;
    if (!res.ok && res.alreadyPacked) {
      secondLabel(res.message);
      addLine({ result: "ALREADY_PROCESSED", message: res.message, orderId: res.orderId, orderNumber: res.orderNumber });
      return;
    }
    if (!res.ok || !res.items || !res.orderId) {
      play("invalid");
      setFeedback({ tone: "error", text: res.message });
      addLine({ result: "INELIGIBLE", message: res.message, orderId: res.orderId, orderNumber: res.orderNumber });
      return;
    }
    play("scan");
    setFeedback({ tone: "waiting", text: res.message });
    setParcel({ code: value, orderId: res.orderId, orderNumber: res.orderNumber ?? value, customerName: res.customerName ?? "", items: res.items, scanned: [] });
  }

  async function finish(open: OpenParcel, scanned: string[]) {
    const res = await adminOrdersApi.packByScan(open.code, scanned);
    play(TONE[res.result].sound);
    setFeedback({ tone: CAMERA_TONE[res.result], text: res.message });
    addLine(res);
    if (res.result === "ACCEPTED") {
      setParcel(null);
      invalidateOrderQueries(queryClient, res.orderId);
    }
  }

  async function addPiece(open: OpenParcel, value: string) {
    if (value.toUpperCase() === open.code.toUpperCase()) {
      setFeedback({ tone: "warn", text: `${open.orderNumber} is open — scan the pieces' stickers` });
      return;
    }
    const scanned = [...open.scanned, value];
    const before = tallyPack(open.items, open.scanned);
    const tally = tallyPack(open.items, scanned);
    setParcel({ ...open, scanned });
    setSwapError(null);
    if (tally.extra.length > before.extra.length) {
      play("invalid");
      setFeedback({ tone: "error", text: `${value} isn't in ${open.orderNumber} — put it back or send it instead`, stop: true });
      return;
    }
    if (tally.complete) return finish(open, scanned);
    play("scan");
    const left = open.items.reduce((n, i) => n + i.quantity, 0) - Object.values(tally.counts).reduce((n, c) => n + c, 0);
    setFeedback({ tone: "ok", text: `${left} more to scan` });
  }

  function putBack(extraCode: string) {
    if (!parcel) return;
    const i = parcel.scanned.map((c) => c.toUpperCase()).lastIndexOf(extraCode.toUpperCase());
    if (i >= 0) setParcel({ ...parcel, scanned: parcel.scanned.filter((_, j) => j !== i) });
    setSwapError(null);
    inputRef.current?.focus();
  }

  async function sendInstead(fromVariantId: string, toCode: string) {
    if (!parcel) return;
    setBusy(true);
    setSwapError(null);
    try {
      const res = await adminOrdersApi.packSwap(parcel.orderId, { fromVariantId, toCode });
      const next = { ...parcel, items: res.items };
      setParcel(next);
      invalidateOrderQueries(queryClient, parcel.orderId);
      if (tallyPack(next.items, next.scanned).complete) await finish(next, next.scanned);
      else play("scan");
    } catch (err) {
      play("failed");
      setSwapError(getErrorMessage(err, "Couldn't change the order — put the piece back"));
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  async function submit(scanned?: string) {
    const value = (scanned ?? code).trim();
    if (!value || (busy && scanned === undefined)) return;
    setBusy(true);
    if (scanned === undefined) setCode("");
    if (checkItems) {
      try {
        if (parcel) await addPiece(parcel, value);
        else await openParcel(value);
      } catch (err) {
        play("failed");
        const text = getErrorMessage(err, "Couldn't reach the server — scan it again");
        setFeedback({ tone: "error", text });
        addLine({ result: "INVALID", message: text });
      } finally {
        setBusy(false);
        if (!camera) inputRef.current?.focus();
      }
      return;
    }
    if (scanned !== undefined) setFeedback({ tone: "busy", text: `Packing ${value}…` });
    try {
      const at = Date.now();
      const res = await adminOrdersApi.packByScan(value);
      const reread = sameLabel(res.orderId, at);
      if (res.result === "ALREADY_PROCESSED") {
        // The label's other code a moment after it was packed: nothing to say. Later: a second copy of the label.
        if (reread) {
          setFeedback(null);
          return;
        }
        secondLabel(res.message);
        setLines((prev) => [{ ...res, id: ++seq.current }, ...prev].slice(0, 5));
        return;
      }
      play(TONE[res.result].sound);
      setFeedback({ tone: CAMERA_TONE[res.result], text: res.message });
      setLines((prev) => [{ ...res, id: ++seq.current }, ...prev].slice(0, 5));
      if (res.result === "ACCEPTED") invalidateOrderQueries(queryClient, res.orderId);
    } catch (err) {
      play("failed");
      setFeedback({ tone: "error", text: getErrorMessage(err, "Couldn't reach the server — scan it again") });
      setLines((prev) => [{ id: ++seq.current, result: "INVALID" as const, message: getErrorMessage(err, "Couldn't reach the server — scan it again") }, ...prev].slice(0, 5));
    } finally {
      setBusy(false);
      if (!camera) inputRef.current?.focus();
    }
  }

  async function undo(line: Line) {
    if (!line.orderId || !line.previousStatus) return;
    try {
      await adminOrdersApi.bulkUpdateOrderStatus([line.orderId], line.previousStatus, "Undo: not packed yet");
      setLines((prev) => prev.map((l) => (l.id === line.id ? { ...l, undone: true } : l)));
      invalidateOrderQueries(queryClient, line.orderId);
    } catch (err) {
      setLines((prev) => [{ id: ++seq.current, result: "INVALID" as const, message: getErrorMessage(err, "Couldn't undo — change the status on the order") }, ...prev].slice(0, 5));
    } finally {
      inputRef.current?.focus();
    }
  }

  return (
    <section aria-label="Pack scan" className="ui-card mt-4 px-4 py-3" data-testid="pack-scan">
      <form
        className="flex flex-wrap items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <ScanLine size={18} className="shrink-0 text-fg-muted" aria-hidden="true" />
        <label htmlFor="pack-scan-code" className="text-sm font-medium text-fg">
          {parcel ? `Scan the pieces for ${parcel.orderNumber}` : "Scan to pack"}
        </label>
        <Input
          ref={inputRef}
          id="pack-scan-code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={parcel ? "Scan each piece's sticker" : "Scan the label, or type the order number and press Enter"}
          autoComplete="off"
          spellCheck={false}
          autoFocus
          className="min-w-0 flex-1 max-sm:basis-full sm:max-w-md"
        />
        <Button type="button" variant="outline" onClick={() => { setFeedback(null); setCamera(true); }} aria-label="Scan with the camera" title="Scan with the camera">
          <Camera size={16} aria-hidden="true" /> <span className="sm:hidden">Camera</span>
        </Button>
        <label className="flex items-center gap-2 text-sm text-fg max-sm:w-full">
          <Switch checked={checkItems} onChange={toggleCheck} aria-label="Check items before packing" />
          Check items
        </label>
        <p className="text-xs text-fg-subtle max-sm:w-full">
          {checkItems ? "Scan the label, then each piece — packed when they match." : "Each scan marks that order Packed."}
        </p>
      </form>
      {parcel && <ParcelCheck parcel={parcel} busy={busy} error={swapError} onPutBack={putBack} onSendInstead={(from, to) => void sendInstead(from, to)} onCancel={() => { setParcel(null); setSwapError(null); inputRef.current?.focus(); }} />}
      {lines.length > 0 && (
        <ul className="mt-2.5 space-y-1" aria-live="polite">
          {lines.map((line, i) => {
            const tone = TONE[line.result];
            const Icon = tone.icon;
            return (
              <li key={line.id} className={cn("flex items-center gap-2 text-sm", i > 0 && "opacity-70")}>
                <Icon size={15} className={cn("shrink-0", tone.className)} aria-hidden="true" />
                <span className={cn("min-w-0 flex-1 truncate", line.undone ? "text-fg-subtle line-through" : "text-fg")}>{line.message}</span>
                {line.result === "ACCEPTED" && line.previousStatus && !line.undone && (
                  <button type="button" onClick={() => void undo(line)} className="shrink-0 rounded-md px-2 py-0.5 text-sm font-semibold text-accent hover:bg-accent/10">
                    <UiText>Undo</UiText>
                  </button>
                )}
                {line.undone && line.previousStatus && <span className="shrink-0 text-xs text-fg-subtle">back in {orderStatusLabel(line.previousStatus)}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {camera && (
        <CameraScanner
          title={parcel ? `Pieces for ${parcel.orderNumber}` : "Scan to pack"}
          scannedCount={packed}
          feedback={feedback}
          onCode={(c) => void submit(c)}
          onClose={() => setCamera(false)}
        />
      )}
    </section>
  );
}

/** The open parcel in Check items: each line with its scanned count, and any piece that isn't in the order. */
function ParcelCheck({
  parcel,
  busy,
  error,
  onPutBack,
  onSendInstead,
  onCancel,
}: {
  parcel: OpenParcel;
  busy: boolean;
  error: string | null;
  onPutBack: (code: string) => void;
  onSendInstead: (fromVariantId: string, toCode: string) => void;
  onCancel: () => void;
}) {
  const tally = tallyPack(parcel.items, parcel.scanned);
  const missing = parcel.items.filter((i) => (tally.counts[i.variantId] ?? 0) < i.quantity);
  return (
    <div className="ui-inset mt-3 bg-surface-muted p-3" data-testid="pack-check">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-sm font-semibold text-fg">
          {parcel.orderNumber}
          {parcel.customerName && <span className="font-normal text-fg-muted"> · {parcel.customerName}</span>}
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <ul className="mt-2 space-y-1.5">
        {parcel.items.map((item) => {
          const n = tally.counts[item.variantId] ?? 0;
          const done = n >= item.quantity;
          return (
            <li key={item.variantId} className="flex items-center gap-2 text-sm" data-testid="pack-check-line">
              <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full", done ? "bg-success-600 text-white" : "border border-line-strong")}>
                {done && <Check size={13} aria-hidden="true" />}
              </span>
              <span className={cn("min-w-0 flex-1 truncate", done ? "text-fg-muted" : "text-fg")}>{packLineName(item)}</span>
              <span className="shrink-0 tabular-nums text-fg-muted">
                {n}/{item.quantity}
              </span>
            </li>
          );
        })}
      </ul>
      {tally.extra.length > 0 && (
        <ul className="mt-3 space-y-2 border-t border-line-subtle pt-3" aria-live="assertive">
          {[...new Set(tally.extra.map((c) => c.toUpperCase()))].map((extra) => (
            <li key={extra} className="text-sm" data-testid="pack-check-extra">
              <p className="flex items-center gap-2 font-medium text-danger-fg">
                <X size={15} className="shrink-0" aria-hidden="true" /> {extra} isn&apos;t in this order
              </p>
              <div className="mt-1.5 flex flex-wrap gap-2 pl-6">
                <Button type="button" variant="outline" disabled={busy} onClick={() => onPutBack(extra)}>
                  Put it back
                </Button>
                {missing.map((m) => (
                  <Button key={m.variantId} type="button" variant="outline" disabled={busy} className="h-auto min-h-10 max-w-full whitespace-normal py-2 text-left" onClick={() => onSendInstead(m.variantId, extra)}>
                    Send instead of {packLineName(m)}
                  </Button>
                ))}
              </div>
            </li>
          ))}
          {error && <li className="pl-6 text-sm text-danger-fg" role="alert">{error}</li>}
        </ul>
      )}
    </div>
  );
}
