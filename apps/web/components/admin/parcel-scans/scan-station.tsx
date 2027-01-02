"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { PARCEL_SCAN_RESULT_LABELS, SCAN_MATCH_LABELS, buildScanIndex, lookupScanCode, type ParcelScanBatchView, type ParcelScanEventRow, type ParcelScanKind, type ParcelScanResult } from "@clothing-brand/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Camera, CheckCircle2, CircleSlash, CloudOff, Loader2, ScanLine, X, XCircle } from "lucide-react";
import { BulkReceiveDialog } from "@/components/admin/orders/bulk-receive-dialog";
import { useCapabilities } from "@/hooks/use-capability";
import { invalidateOrderQueries, orderKeys } from "@/components/admin/orders/order-domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { ApiError, getErrorMessage } from "@/lib/api-client";
import { getOrderStats } from "@/lib/api/admin-orders";
import * as scansApi from "@/lib/api/parcel-scans";
import { formatCount, formatStoreTime, formatBookDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Modal } from "@/components/ui/modal";
import { isSameLabelReread, recountScan, type LastRead } from "@/lib/scan-reread";
import { CameraScanner } from "./camera-scanner";
import { DispatchParcel, LastParcel, DispatchProgress } from "./scan-station-parts";
import { ScannerBar } from "./scanner-bar";
import { useScannerSound, useScannerVoice, type ScannerTone } from "./scanner-sound";
import { UiText } from "@/components/ui/ui-text";

/**
 * A scanning station (Order Operations plan, phase 4): a USB keyboard-wedge scanner types the code and presses Enter into
 * an input that always keeps focus; a phone can use its camera instead. Every scan is answered at once — colour, words,
 * a sound and a screen-reader announcement. Scans are queued on the device with their own id, so twenty fast scans are
 * never lost, and a scan made offline waits (clearly marked) until the server has judged it; confirming stays off until
 * every scan has an answer. Confirming writes the handover / receipt — never stock, money or the order's status.
 *
 * Dispatch answers from the manifest (every parcel the rider may take, with all its codes): the beep, colour and
 * vibration come in milliseconds, before the server has replied; the server's answer still decides, and is announced
 * only when it differs. A Steadfast label carries a QR and a barcode for the same parcel, and the camera reads both: the
 * second code of a parcel already in the batch is dropped without a sound — one parcel, one beep. The same parcel read
 * again after a pause or after another parcel is a second packet with a copy of its label: that stops the scan
 * (scan-reread.ts). Before a handover the packets can be counted, and recounted by scanning, which finds such a packet.
 */

type Pending = {
  clientScanId: string;
  code: string;
  at: string;
  state: "sending" | "waiting" | "failed";
  error?: string;
  /** The parcel the manifest named, when it did. */
  orderId?: string;
  /** What was already announced from the manifest — the server's answer is announced again only if it differs. */
  announced?: ParcelScanResult;
};

const COPY: Record<ParcelScanKind, { title: string; confirm: (n: number) => string; done: string; empty: string; queues: { id: string; label: string }[] }> = {
  DISPATCH: {
    title: "Dispatch",
    confirm: (n) => `Confirm handover of ${n} parcel${n === 1 ? "" : "s"}`,
    done: "Handed to the courier",
    empty: "Scan each parcel as the rider takes it. Only booked, confirmed orders are added.",
    queues: [
      { id: "handoverPending", label: "Handover pending" },
      { id: "stuckInTransit", label: "Stuck in transit" },
    ],
  },
  RETURN: {
    title: "Returns in",
    confirm: (n) => `Confirm ${n} parcel${n === 1 ? "" : "s"} received`,
    done: "Back in the shop, not in stock yet",
    empty: "Scan each parcel as it comes back. Stock is unchanged until the parcel is inspected on its order.",
    queues: [
      { id: "comingBack", label: "Coming back" },
      { id: "inspectionPending", label: "To inspect" },
      { id: "scanDiscrepancy", label: "Discrepancy" },
      { id: "returnOverdue", label: "Return overdue" },
      { id: "deliveredUnpaid", label: "Delivered, COD 0" },
    ],
  },
};

const MANIFEST_KEY = ["parcel-scan-manifest"] as const;

const RESULT_TONE: Record<ParcelScanResult, "ok" | "warn" | "error"> = { ACCEPTED: "ok", DUPLICATE: "warn", ALREADY_PROCESSED: "warn", INVALID: "error", INELIGIBLE: "error" };

/** The sound for each answer (scanner-sound.ts): recognised, already done, not our code, can't be used here. */
const RESULT_SOUND: Record<ParcelScanResult, ScannerTone> = { ACCEPTED: "scan", DUPLICATE: "duplicate", ALREADY_PROCESSED: "duplicate", INVALID: "unknown", INELIGIBLE: "invalid" };

/** Short spoken phrase for optional voice feedback — concise so fast scanning stays crisp. */
function voicePhraseForScan(kind: ParcelScanKind, event: Pick<ParcelScanEventRow, "result" | "message" | "discrepancy"> | { result: ParcelScanResult; message: string; discrepancy?: boolean }): string {
  if (event.result === "ACCEPTED") return event.discrepancy ? "Added, check discrepancy" : "Added";
  if (event.result === "DUPLICATE") return "Duplicate";
  if (event.result === "ALREADY_PROCESSED") return kind === "DISPATCH" ? "Already handed over" : "Already received";
  if (event.result === "INVALID") return "Unknown code";
  const lower = event.message.toLowerCase();
  if (lower.includes("cancelled")) return "Cancelled, do not ship";
  if (lower.includes("not booked") || lower.includes("isn't booked")) return "Not booked";
  if (lower.includes("confirmed")) return "Not confirmed";
  if (lower.includes("trash")) return "In trash";
  return "Cannot scan";
}

function newScanId() {
  return (crypto.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, "").slice(0, 32);
}

export function ScanStation({ kind }: { kind: ParcelScanKind }) {
  const copy = COPY[kind];
  const queryClient = useQueryClient();
  const sound = useScannerSound();
  const play = sound.play;
  const voice = useScannerVoice();
  const speak = voice.speak;
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [lastCode, setLastCode] = useState<string | null>(null);
  // DISPATCH: the last parcel scanned, opened beside the batch — its lines, and an optional content check (scan each
  // item's SKU; a code that is none of its SKUs goes to the batch as the next parcel).
  const [peekId, setPeekId] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState<Map<string, number>>(new Map());
  // The parcel's lines are fetched only when the operator opens them — never on every scan.
  const [peekOpen, setPeekOpen] = useState(false);
  const { data: peek } = useQuery({ queryKey: ["parcel-peek", peekId], queryFn: () => scansApi.getParcel(peekId!), enabled: kind === "DISPATCH" && Boolean(peekId) && (peekOpen || checking) });
  const [code, setCode] = useState("");
  const [batch, setBatch] = useState<ParcelScanBatchView | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [pending, setPending] = useState<Pending[]>([]);
  // The scan queue's source of truth (the sender reads it between awaits); `pending` mirrors it for rendering.
  const queueRef = useRef<Pending[]>([]);
  const setQueue = useCallback((fn: (cur: Pending[]) => Pending[]) => {
    queueRef.current = fn(queueRef.current);
    setPending(queueRef.current);
  }, []);
  const [last, setLast] = useState<{ tone: "ok" | "warn" | "error" | "waiting"; text: string; stop?: boolean } | null>(null);
  const [online, setOnline] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [finished, setFinished] = useState<ParcelScanBatchView | null>(null);
  // RETURN: the parcels just confirmed can be put into stock right away, while they are in hand (at most 100 at once).
  const { can } = useCapabilities();
  const [finishing, setFinishing] = useState<string[] | null>(null);
  const finishIds =
    kind === "RETURN" && finished && can("returns.manage")
      ? [...new Set(finished.events.flatMap((e) => (e.result === "ACCEPTED" && !e.voided && e.orderId ? [e.orderId] : [])))].slice(0, 100)
      : [];
  const [cameraOpen, setCameraOpen] = useState(false);
  // DISPATCH: the packet count asked before a handover, and the recount by scanning when it doesn't match.
  const [countOpen, setCountOpen] = useState(false);
  const [recount, setRecount] = useState<{ seen: ReadonlySet<string>; doubles: string[] } | null>(null);
  const recountRef = useRef(recount);
  recountRef.current = recount;
  // The last parcel read (manifest or server), to tell the same label read twice from a second packet with its copy.
  const lastReadRef = useRef<LastRead | null>(null);
  const serverReadRef = useRef<LastRead | null>(null);
  const storageKey = `parcel-scan-queue:${kind}`;

  const { data: stats } = useQuery({ queryKey: orderKeys.stats, queryFn: getOrderStats, refetchInterval: 60_000 });
  const { data: summary } = useQuery({ queryKey: ["parcel-scan-summary"], queryFn: scansApi.dispatchSummary, refetchInterval: 60_000 });
  const { data: automation } = useQuery({ queryKey: ["courier-automation"], queryFn: scansApi.latestAutomation, staleTime: 5 * 60_000 });
  const { data: manifest } = useQuery({ queryKey: MANIFEST_KEY, queryFn: scansApi.dispatchManifest, enabled: kind === "DISPATCH", refetchInterval: 120_000, staleTime: 60_000 });
  const scanIndex = useMemo(() => (manifest ? buildScanIndex(manifest.parcels) : null), [manifest]);
  const parcelById = useMemo(() => new Map((manifest?.parcels ?? []).map((p) => [p.orderId, p])), [manifest]);

  // Resume this operator's open batch; restore scans still queued on this device (made offline before a refresh).
  const loadBatch = useCallback(async () => {
    setLoadState("loading");
    try {
      const { batch } = await scansApi.currentBatch(kind);
      setBatch(batch);
      setLoadState("ready");
    } catch {
      setLoadState("error");
    }
  }, [kind]);
  useEffect(() => {
    void loadBatch();
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "[]") as Pending[];
      if (Array.isArray(saved) && saved.length) setQueue(() => saved.map((p) => ({ ...p, state: "waiting" as const })));
    } catch {
      // Nothing saved.
    }
  }, [loadBatch, storageKey, setQueue]);
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(pending.filter((p) => p.state !== "failed")));
    } catch {
      // Storage full / blocked: the queue still lives for this page.
    }
  }, [pending, storageKey]);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    setOnline(navigator.onLine);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  // The wedge scanner types into whatever has focus: keep it on the scan box unless the operator is using another control.
  useEffect(() => {
    const refocus = () => {
      const active = document.activeElement as HTMLElement | null;
      const elsewhere = active && active !== document.body && active !== inputRef.current && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT" || active.closest("[role=dialog]"));
      if (!elsewhere && !cameraOpen) inputRef.current?.focus({ preventScroll: true });
    };
    const t = window.setInterval(refocus, 800);
    refocus();
    return () => window.clearInterval(t);
  }, [cameraOpen]);

  // A wedge scanner that fires while focus is elsewhere (a button, the page) must neither lose characters nor trigger the
  // admin's keyboard shortcuts ("N" = new order, "G …" = go to): keystrokes not aimed at another field are taken here, in
  // the capture phase, and typed into the scan box.
  const codeRef = useRef("");
  codeRef.current = code;
  const submitRef = useRef<(raw: string) => void>(() => {});
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (cameraOpen || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t === inputRef.current) return;
      const editable = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if (editable || t?.closest("[role=dialog]")) return;
      if (e.key === "Enter" && codeRef.current) {
        e.preventDefault();
        e.stopImmediatePropagation();
        submitRef.current(codeRef.current);
      } else if (e.key.length === 1) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setCode((c) => c + e.key);
        inputRef.current?.focus({ preventScroll: true });
      }
    }
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [cameraOpen]);

  const batchRef = useRef<ParcelScanBatchView | null>(null);
  batchRef.current = batch;
  // The parcels accepted in this batch, read by submit() between renders.
  const acceptedRef = useRef<ReadonlySet<string>>(new Set());
  const ensureBatch = useCallback(async () => {
    if (batchRef.current && batchRef.current.status === "OPEN") return batchRef.current;
    const created = await scansApi.createBatch(kind);
    batchRef.current = created;
    setBatch(created);
    return created;
  }, [kind]);

  /** One answer: colour and words on screen, its sound and vibration, and (when on) a short spoken phrase. At dispatch a
   * parcel already counted is a stop — a packet the rider must not take twice. (The same label read twice in a row never
   * reaches here: submit() drops it.) */
  const announce = useCallback(
    (result: ParcelScanResult, text: string, phrase: string) => {
      const counted = kind === "DISPATCH" && (result === "DUPLICATE" || result === "ALREADY_PROCESSED");
      setLast({ tone: counted ? "error" : RESULT_TONE[result], text, stop: result === "INELIGIBLE" || counted });
      play(counted ? "invalid" : RESULT_SOUND[result]);
      speak(phrase);
    },
    [kind, play, speak],
  );
  const showParcel = useCallback((orderId: string) => {
    setPeekId(orderId);
    setChecked(new Map());
  }, []);

  // One sender at a time, in scan order: the server's answers come back in the order the parcels were scanned.
  const sending = useRef(false);
  const recountStepRef = useRef<(orderId: string, orderNumber: string, reread: boolean) => boolean>(() => false);
  const flush = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      for (;;) {
        const next = queueRef.current.find((p) => p.state !== "failed");
        if (!next) break;
        setQueue((cur) => cur.map((p) => (p.clientScanId === next.clientScanId ? { ...p, state: "sending" } : p)));
        try {
          const b = await ensureBatch();
          const event = await scansApi.recordScan(b.id, next.code, next.clientScanId);
          setQueue((cur) => cur.filter((p) => p.clientScanId !== next.clientScanId));
          // Without the manifest the server names the parcel: the same label's other code, read a moment later, is
          // dropped here as it would have been on the device.
          const readAt = Date.parse(next.at);
          const sameLabel = event.result === "DUPLICATE" && !next.announced && Boolean(event.orderId) && isSameLabelReread(serverReadRef.current, event.orderId!, readAt);
          if (event.orderId) serverReadRef.current = { orderId: event.orderId, at: readAt };
          if (sameLabel) {
            setQueue((cur) => cur.filter((p) => p.clientScanId !== next.clientScanId));
            continue;
          }
          // A recount scan the manifest couldn't name (not loaded yet): the server named a parcel of this batch.
          if (recountRef.current && event.result === "DUPLICATE" && !next.announced && event.orderId) {
            recountStepRef.current(event.orderId, event.orderNumber ?? event.code, false);
            continue;
          }
          setBatch((cur) => (cur ? { ...cur, events: [event, ...cur.events.filter((e) => e.clientScanId !== event.clientScanId)], accepted: cur.accepted + (event.result === "ACCEPTED" ? 1 : 0) } : cur));
          // Already announced from the manifest and the server agrees: nothing more to say.
          if (next.announced !== event.result) {
            announce(event.result, event.result === "ACCEPTED" ? `Added — ${event.message}` : event.message, voicePhraseForScan(kind, event));
          }
          if (event.orderId && event.result === "ACCEPTED" && !next.announced) showParcel(event.orderId);
        } catch (err) {
          const transient = !(err instanceof ApiError) || err.status === 0 || err.status >= 500 || err.status === 429;
          if (transient) {
            // Kept on the device, marked, and retried — never shown as done before the server says so.
            setQueue((cur) => cur.map((p) => (p.clientScanId === next.clientScanId ? { ...p, state: "waiting" } : p)));
            setLast({ tone: "waiting", text: `Saved on this device — waiting for the connection (${next.code})` });
            break;
          }
          if (err.status === 409) {
            // The batch was closed elsewhere: start a fresh one and retry this scan there.
            batchRef.current = null;
            setBatch(null);
            setQueue((cur) => cur.map((p) => (p.clientScanId === next.clientScanId ? { ...p, state: "waiting" } : p)));
            continue;
          }
          setQueue((cur) => cur.map((p) => (p.clientScanId === next.clientScanId ? { ...p, state: "failed", error: getErrorMessage(err, "Refused") } : p)));
          play("failed");
          speak("Scan failed");
          setLast({ tone: "error", text: `${next.code}: ${getErrorMessage(err, "Refused")}` });
        }
      }
    } finally {
      sending.current = false;
    }
  }, [announce, ensureBatch, kind, play, setQueue, showParcel, speak]);

  // Retry what is waiting when the connection comes back, and every few seconds while anything waits.
  const waitingCount = pending.filter((p) => p.state === "waiting").length;
  useEffect(() => {
    if (!waitingCount) return;
    const t = window.setInterval(() => void flush(), 5000);
    return () => window.clearInterval(t);
  }, [waitingCount, flush]);
  useEffect(() => {
    if (online) void flush();
  }, [online, flush]);

  submitRef.current = (raw: string) => submit(raw);
  function submit(raw: string) {
    const value = raw.trim();
    if (!value) return;
    setLastCode(value);
    if (checkItem(value)) {
      setCode("");
      return;
    }
    setCode("");
    const scanned: Pending = { clientScanId: newScanId(), code: value, at: new Date().toISOString(), state: "waiting" };
    const parcel = scanIndex ? lookupScanCode(scanIndex, value) : null;
    if (parcel) {
      const now = Date.now();
      const reread = isSameLabelReread(lastReadRef.current, parcel.orderId, now);
      lastReadRef.current = { orderId: parcel.orderId, at: now };
      if (recountRef.current && recountStep(parcel.orderId, parcel.orderNumber, reread)) return;
      const counted = acceptedRef.current.has(parcel.orderId) || queueRef.current.some((p) => p.orderId === parcel.orderId);
      // The other code of the label just read (QR + barcode), or the label held in view: one parcel, one beep.
      if (reread) return;
      if (counted) {
        // The same parcel again, later: a second packet carrying a copy of this label. It is logged on the batch.
        announce("DUPLICATE", `${parcel.orderNumber} is already in this batch. Is this a second packet with the same label? Keep one, open the other.`, "Second label. Check for a double packet");
        scanned.orderId = parcel.orderId;
        scanned.announced = "DUPLICATE";
        setQueue((cur) => [...cur, scanned]);
        queueMicrotask(() => void flush());
        return;
      }
      const elsewhere = parcel.openBatch && parcel.openBatch.id !== batchRef.current?.id;
      const verdict = elsewhere
        ? { result: "ALREADY_PROCESSED" as const, message: `${parcel.orderNumber} is already in ${parcel.openBatch!.by ? `${parcel.openBatch!.by}'s` : "another"} open batch` }
        : parcel.verdict;
      announce(verdict.result, verdict.result === "ACCEPTED" ? `Added — ${verdict.message}` : verdict.message, voicePhraseForScan(kind, { result: verdict.result, message: verdict.message }));
      if (verdict.result === "ACCEPTED") showParcel(parcel.orderId);
      scanned.orderId = parcel.orderId;
      scanned.announced = verdict.result;
    }
    setQueue((cur) => [...cur, scanned]);
    queueMicrotask(() => void flush());
  }

  /** Recount (DISPATCH): a parcel of the batch is ticked once; seen again it is the double packet. True when handled. */
  function recountStep(orderId: string, orderNumber: string, reread: boolean) {
    const rc = recountRef.current;
    if (!rc) return false;
    const answer = reread ? "reread" : recountScan(acceptedRef.current, rc.seen, null, orderId, Date.now());
    if (answer === "not-in-batch") return false;
    if (answer === "reread") return true;
    if (answer === "double") {
      const next = { seen: rc.seen, doubles: rc.doubles.includes(orderNumber) ? rc.doubles : [...rc.doubles, orderNumber] };
      recountRef.current = next;
      setRecount(next);
      play("invalid");
      speak("Double packet");
      setLast({ tone: "error", text: `Double packet: ${orderNumber} was already counted. This packet has a copy of its label — take it out and open it.`, stop: true });
      return true;
    }
    const seen = new Set(rc.seen).add(orderId);
    const next = { seen, doubles: rc.doubles };
    recountRef.current = next;
    setRecount(next);
    const total = acceptedRef.current.size;
    play(seen.size >= total ? "success" : "scan");
    speak(seen.size >= total ? "All counted" : `${seen.size}`);
    setLast({ tone: "ok", text: `Counted ${seen.size} of ${total} — ${orderNumber}` });
    return true;
  }

  recountStepRef.current = recountStep;

  function startRecount() {
    setCountOpen(false);
    const next = { seen: new Set<string>(), doubles: [] };
    recountRef.current = next;
    setRecount(next);
    lastReadRef.current = null;
    setLast({ tone: "warn", text: "Recount: scan every packet on the table once more. A packet with a copy of a label stops the scan." });
    inputRef.current?.focus();
  }

  function endRecount() {
    recountRef.current = null;
    setRecount(null);
    setLast(null);
    inputRef.current?.focus();
  }

  /** DISPATCH content check: a scan of one of the open parcel's own SKUs ticks it (nothing is written). True if it was. */
  function checkItem(value: string) {
    if (kind !== "DISPATCH" || !checking || !peek) return false;
    const line = peek.lines.find((l) => l.sku.toLowerCase() === value.toLowerCase());
    if (!line) return false;
    const n = checked.get(line.orderItemId) ?? 0;
    if (n >= line.ordered) {
      play("duplicate");
      speak("Already checked");
      setLast({ tone: "warn", text: `All ${line.ordered} × ${line.name} already checked` });
      return true;
    }
    setChecked((m) => new Map(m).set(line.orderItemId, n + 1));
    const done = peek.lines.every((l) => (l.orderItemId === line.orderItemId ? n + 1 : (checked.get(l.orderItemId) ?? 0)) >= l.ordered);
    play(done ? "success" : "scan");
    speak(done ? "All items checked" : `${n + 1} of ${line.ordered}`);
    setLast({ tone: "ok", text: done ? `${peek.orderNumber}: every item checked` : `${line.name}: ${n + 1} of ${line.ordered} checked` });
    return true;
  }

  async function confirm() {
    if (!batch) return;
    setConfirming(true);
    try {
      const done = await scansApi.confirmBatch(batch.id);
      setFinished(done);
      setBatch(null);
      batchRef.current = null;
      invalidateOrderQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["parcel-scan-summary"] });
      void queryClient.invalidateQueries({ queryKey: MANIFEST_KEY });
      setPeekId(null);
      setPeekOpen(false);
      setCountOpen(false);
      recountRef.current = null;
      setRecount(null);
      lastReadRef.current = null;
      serverReadRef.current = null;
      play("success");
      speak(`Confirmed ${done.accepted} ${done.accepted === 1 ? "parcel" : "parcels"}`);
      toast.success(`${done.accepted} parcel${done.accepted === 1 ? "" : "s"} confirmed`);
      // Ready for the next parcel straight away (the scanner types into whatever has focus).
      inputRef.current?.focus();
    } catch (err) {
      play("failed");
      speak("Could not confirm batch");
      toast.error(getErrorMessage(err, "Couldn't confirm the batch"));
      if (batch) setBatch(await scansApi.getBatch(batch.id).catch(() => batch));
    } finally {
      setConfirming(false);
    }
  }

  async function remove(event: ParcelScanEventRow) {
    if (!batch) return;
    try {
      setBatch(await scansApi.voidScan(batch.id, event.id));
    } catch (err) {
      toast.error(getErrorMessage(err, "Couldn't remove the scan"));
    }
  }

  async function cancel() {
    if (!batch) return;
    try {
      await scansApi.cancelBatch(batch.id);
      setBatch(null);
      batchRef.current = null;
      setLast(null);
    } catch (err) {
      toast.error(getErrorMessage(err, "Couldn't cancel the batch"));
    }
  }

  const events = useMemo(() => (batch?.events ?? []).filter((e) => !e.voided), [batch]);
  const accepted = events.filter((e) => e.result === "ACCEPTED").length;
  const acceptedOrderIds = useMemo(() => new Set(events.filter((e) => e.result === "ACCEPTED" && e.orderId).map((e) => e.orderId!)), [events]);
  acceptedRef.current = acceptedOrderIds;
  const unanswered = pending.filter((p) => p.state !== "failed").length;
  const canConfirm = Boolean(batch) && accepted > 0 && unanswered === 0 && online && !confirming;
  const dispatchMetrics = useMemo(() => {
    if (kind !== "DISPATCH" || !summary || summary.bookedToday <= 0) return null;
    const remaining = summary.remaining ?? [];
    const inBatchToday = remaining.filter((r) => acceptedOrderIds.has(r.orderId)).length;
    const remainingCount = Math.max(0, (summary.remainingTotal ?? remaining.length) - inBatchToday);
    const accounted = Math.min(summary.bookedToday, summary.handedOverToday + inBatchToday);
    const allDone = remainingCount === 0;
    const label = allDone ? `${accounted}/${summary.bookedToday} · All done` : `${accounted}/${summary.bookedToday} · ${remainingCount} left`;
    return { accounted, remainingCount, allDone, label };
  }, [kind, summary, acceptedOrderIds]);

  if (loadState === "loading") return <div className="mt-4 h-48 rounded-xl ui-skeleton" aria-hidden="true" />;
  if (loadState === "error")
    return (
      <div className="ui-card mt-4 p-6 text-sm max-sm:px-4 max-sm:py-5">
        <p className="text-fg"><UiText>Couldn&apos;t open the scanning station.</UiText></p>
        <Button className="mt-3" variant="outline" size="sm" onClick={() => void loadBatch()}>
          Try again
        </Button>
      </div>
    );

  return (
    <div className="mt-4 space-y-4">
      <ScannerBar
        mode={kind}
        ready={focused}
        online={online}
        lastCode={lastCode}
        sound={sound.enabled}
        onSound={sound.setEnabled}
        voice={voice.enabled}
        voiceSupported={voice.supported}
        onVoice={voice.setEnabled}
      />

      {finished && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success-line bg-success-soft px-4 py-3 text-sm text-success-fg">
          <span className="flex items-center gap-2">
            <CheckCircle2 size={16} className="shrink-0" aria-hidden="true" /> {copy.done}: {finished.accepted} parcel{finished.accepted === 1 ? "" : "s"} ({formatStoreTime(finished.confirmedAt ?? finished.createdAt)}).
          </span>
          <div className="flex flex-wrap gap-2 max-sm:w-full">
            {finishIds.length > 0 && (
              <Button className="min-h-[44px] max-sm:flex-1" onClick={() => setFinishing(finishIds)} data-testid="finish-batch">
                Finish {finishIds.length === 1 ? "this parcel" : `${finishIds.length} parcels`}
              </Button>
            )}
            <Button className="min-h-[44px]" variant="outline" onClick={() => setFinished(null)}>
              {finishIds.length > 0 ? "Later" : "Close"}
            </Button>
          </div>
        </div>
      )}
      {kind === "RETURN" && <BulkReceiveDialog open={finishing !== null} orderIds={finishing ?? []} onClose={() => setFinishing(null)} onDone={() => setFinished(null)} />}

      {/* Primary scan card first so mobile operators reach the camera button immediately without scrolling. */}
      <div className="ui-card space-y-3 p-4 sm:p-5">
        {/* Phones: a thumb-sized camera button first; a USB or Bluetooth scanner still types into the box below. */}
        <Button
          type="button"
          variant="primary"
          className="min-h-[48px] w-full rounded-xl py-2.5 text-base font-semibold sm:hidden"
          onClick={() => {
            sound.unlock();
            setCameraOpen(true);
          }}
          data-testid="open-camera-mobile"
        >
          <Camera size={19} aria-hidden="true" />
          <span className="truncate">
            {dispatchMetrics ? `Scan parcels · ${dispatchMetrics.label}` : `Open camera scanner${accepted > 0 ? ` (${accepted})` : ""}`}
          </span>
        </Button>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sound.unlock();
            submit(code);
          }}
          className="flex gap-2"
        >
          <label className="relative block min-w-0 flex-1">
            <span className="sr-only"><UiText>Scan or type a parcel code</UiText></span>
            <ScanLine size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
            <Input
              ref={inputRef}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder="Scan or type a code"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              enterKeyHint="go"
              inputMode="text"
              className="!h-12 pl-10 text-base"
              data-testid="scan-input"
            />
          </label>
          <Button
            type="button"
            variant="outline"
            className="hidden h-12 shrink-0 gap-2 px-3.5 sm:inline-flex"
            aria-label="Scan with the camera"
            onClick={() => {
              sound.unlock();
              setCameraOpen(true);
            }}
          >
            <Camera size={18} />
            <span><UiText>Camera</UiText></span>
          </Button>
        </form>

        <div
          aria-live="assertive"
          role="status"
          data-testid="scan-feedback"
          data-tone={last?.tone ?? ""}
          className={cn(
            "mt-3 flex min-h-[44px] items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium",
            !last && "bg-surface-muted text-fg-muted",
            last?.tone === "ok" && "bg-success-soft text-success-fg",
            last?.tone === "warn" && "bg-warning-soft text-warning-fg",
            last?.tone === "error" && "bg-danger-soft text-danger-fg",
            last?.tone === "waiting" && "bg-info-soft text-info-fg",
          )}
        >
          {last?.tone === "ok" && <CheckCircle2 size={16} aria-hidden="true" />}
          {last?.tone === "warn" && <AlertTriangle size={16} aria-hidden="true" />}
          {last?.tone === "error" && <XCircle size={16} aria-hidden="true" />}
          {last?.tone === "waiting" && <CloudOff size={16} aria-hidden="true" />}
          <span>{last?.text ?? copy.empty}</span>
        </div>

        {!online && (
          <p className="mt-2 flex items-center gap-2 text-xs text-info-fg">
            <CloudOff size={13} aria-hidden="true" /> <UiText>Offline — scans are kept on this device and checked when the connection is back. Confirming waits until then.</UiText>
          </p>
        )}
      </div>

      {kind === "DISPATCH" && summary && summary.bookedToday > 0 && (
        <DispatchProgress summary={summary} acceptedOrderIds={acceptedOrderIds} onAdd={(orderNumber) => { sound.unlock(); submit(orderNumber); }} />
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        {summary && (
          <span className="rounded-full bg-surface px-3 py-1.5 text-fg-muted ring-1 ring-line-subtle" data-testid="dispatch-summary">
            {kind === "DISPATCH"
              ? `Today: ${formatCount(summary.bookedToday)} booked · ${formatCount(summary.handedOverToday)} handed over · ${formatCount(summary.receivedBackToday)} returned`
              : `Today: ${formatCount(summary.receivedBackToday)} received back · ${formatCount(summary.handedOverToday)} handed over`}
          </span>
        )}
        {copy.queues.map((q) => (
          <Link key={q.id} href={`/admin/orders?f.queue=${q.id}`} className="rounded-full bg-surface px-3 py-1.5 text-fg ring-1 ring-line-subtle hover:ring-line-strong">
            <UiText>{q.label}</UiText> <span className="tabular-nums text-fg-subtle">{formatCount(stats?.queueCounts?.[q.id as keyof NonNullable<typeof stats>["queueCounts"]] ?? 0)}</span>
          </Link>
        ))}
      </div>

      {automation?.run && (
        <p className="text-xs text-fg-muted" data-testid="courier-check">
          Daily courier check {formatBookDate(automation.run.day)}: {automation.run.stuckInTransit} stuck in transit · {automation.run.returnOverdue} overdue return
          {automation.run.returnOverdue === 1 ? "" : "s"} · {automation.run.payoutsChecked} payout{automation.run.payoutsChecked === 1 ? "" : "s"} checked
          {automation.run.outcome !== "OK" && automation.run.message ? <span className="text-warning-fg"> — {automation.run.message}</span> : null}
        </p>
      )}

      {kind === "DISPATCH" && peekId && (peekOpen || checking) && peek ? (
        <DispatchParcel parcel={peek} checking={checking} checked={checked} onCheck={(on) => { setChecking(on); setChecked(new Map()); }} onClose={() => { setPeekOpen(false); setChecking(false); }} />
      ) : kind === "DISPATCH" && peekId && parcelById.get(peekId) ? (
        <LastParcel parcel={parcelById.get(peekId)!} loading={peekOpen && !peek} onOpen={() => setPeekOpen(true)} />
      ) : null}

      <section aria-label="Scans in this batch" className="ui-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle px-4 py-3">
          <h2 className="ui-subheading">
            <UiText>This batch</UiText> <span className="font-normal text-fg-muted">· {accepted} to confirm{unanswered ? ` · ${unanswered} waiting` : ""}</span>
          </h2>
          {batch && (
            <button type="button" className="text-xs text-fg-muted underline-offset-2 hover:underline" onClick={() => void cancel()}>
              <UiText>Cancel batch</UiText>
            </button>
          )}
        </div>
        {pending.length === 0 && events.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-fg-muted"><UiText>No scans yet.</UiText></p>
        ) : (
          <ul className="max-h-[50vh] divide-y divide-line-subtle overflow-y-auto" data-testid="scan-list">
            {pending.map((p) => (
              <li key={p.clientScanId} className="flex items-center gap-3 px-4 py-2.5 text-sm" data-testid="scan-row" data-result={p.state === "failed" ? "FAILED" : "PENDING"}>
                {p.state === "sending" ? <Loader2 size={15} className="animate-spin text-fg-subtle" aria-hidden="true" /> : p.state === "failed" ? <XCircle size={15} className="text-danger-fg" aria-hidden="true" /> : <CloudOff size={15} className="text-info-fg" aria-hidden="true" />}
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg">{p.code}</span>
                <span className={cn("text-xs", p.state === "failed" ? "text-danger-fg" : "text-info-fg")}>{p.state === "failed" ? p.error : p.state === "sending" ? "Checking…" : "Waiting for connection"}</span>
                {p.state === "failed" && (
                  <button type="button" aria-label={`Dismiss ${p.code}`} className="flex h-8 w-8 items-center justify-center rounded-full text-fg-muted hover:bg-accent/[0.05]" onClick={() => setQueue((cur) => cur.filter((x) => x.clientScanId !== p.clientScanId))}>
                    <X size={14} />
                  </button>
                )}
              </li>
            ))}
            {events.map((e) => {
              const tone = RESULT_TONE[e.result];
              return (
                <li key={e.id} className="flex items-center gap-3 px-4 py-2.5 text-sm" data-testid="scan-row" data-result={e.result}>
                  {tone === "ok" ? <CheckCircle2 size={15} className="shrink-0 text-success-fg" aria-hidden="true" /> : tone === "warn" ? <AlertTriangle size={15} className="shrink-0 text-warning-fg" aria-hidden="true" /> : <CircleSlash size={15} className="shrink-0 text-danger-fg" aria-hidden="true" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-fg">
                      {e.orderNumber ? (
                        <Link href={`/admin/orders?open=${e.orderId}`} className="font-medium hover:underline">
                          {e.orderNumber}
                        </Link>
                      ) : (
                        <span className="font-mono text-xs">{e.code}</span>
                      )}
                      {e.customerName && <span className="text-fg-muted"> · {e.customerName}</span>}
                    </span>
                    <span className={cn("block truncate text-xs", tone === "ok" ? "text-fg-subtle" : tone === "warn" ? "text-warning-fg" : "text-danger-fg")}>
                      {e.result === "ACCEPTED" ? (e.discrepancy ? e.message : PARCEL_SCAN_RESULT_LABELS.ACCEPTED) : e.message}
                      {e.resolvedBy && e.result === "ACCEPTED" ? ` · ${SCAN_MATCH_LABELS[e.resolvedBy]}` : ""}
                    </span>
                  </span>
                  {e.discrepancy && <span className="rounded-full bg-warning-100 px-2 py-0.5 text-xs font-medium text-warning-fg"><UiText>Check</UiText></span>}
                  {e.result === "ACCEPTED" && batch?.status === "OPEN" && (
                    <button type="button" aria-label={`Remove ${e.orderNumber ?? e.code} from the batch`} className="flex h-8 w-8 items-center justify-center rounded-full text-fg-muted hover:bg-accent/[0.05]" onClick={() => void remove(e)}>
                      <X size={14} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="sticky bottom-[var(--call-lift,0px)] z-10 -mx-4 border-t border-line bg-canvas px-4 py-3 sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        {recount && (
          <div className={cn("mb-3 rounded-xl px-3.5 py-3 text-sm", recount.doubles.length ? "bg-danger-soft text-danger-fg" : "bg-surface-muted text-fg")} data-testid="recount-panel" role="status">
            <p className="font-semibold tabular-nums">
              Recount: {recount.seen.size} of {accepted} packets scanned
              {recount.doubles.length ? ` · ${recount.doubles.length} double packet${recount.doubles.length === 1 ? "" : "s"}` : ""}
            </p>
            {recount.doubles.length > 0 ? (
              <p className="mt-1">Take out and open: {recount.doubles.join(", ")}. Put the item back on the shelf or with its right order.</p>
            ) : (
              <p className="mt-1 text-fg-muted"><UiText>Scan every packet on the table once more. A second packet with the same label stops the scan.</UiText></p>
            )}
            <button type="button" className="mt-2 text-xs font-medium underline underline-offset-2" onClick={endRecount}>
              <UiText>End recount</UiText>
            </button>
          </div>
        )}
        <Button
          className="min-h-[48px] w-full sm:w-auto"
          disabled={!canConfirm}
          loading={confirming}
          onClick={() => (kind === "DISPATCH" && !recount ? setCountOpen(true) : void confirm())}
          data-testid="confirm-batch"
        >
          {copy.confirm(accepted)}
        </Button>
        {unanswered > 0 && <p className="mt-1.5 text-xs text-fg-muted"><UiText>Confirm unlocks once every scan has been checked by the server.</UiText></p>}
      </div>

      <Modal
        open={countOpen}
        onClose={() => setCountOpen(false)}
        title="Count the packets"
        widthClassName="max-w-sm"
        footer={
          <div className="flex w-full flex-col gap-2 sm:flex-row-reverse">
            <Button className="min-h-[48px] sm:flex-1" loading={confirming} onClick={() => void confirm()} data-testid="count-matches">
              {accepted} packet{accepted === 1 ? "" : "s"} — hand over
            </Button>
            <Button variant="outline" className="min-h-[48px] sm:flex-1" onClick={startRecount} data-testid="count-differs">
              Count is different
            </Button>
          </div>
        }
      >
        <p className="text-center text-5xl font-semibold tabular-nums text-fg" data-testid="count-expected">{accepted}</p>
        <p className="mt-2 text-center text-sm text-fg-muted">
          <UiText>Count the packets the rider is taking. More packets than this means a label went on two packets — recount by scanning to find it.</UiText>
        </p>
      </Modal>

      {cameraOpen && (
        <CameraScanner
          title={kind === "DISPATCH" ? "Dispatch scanner" : "Returns in scanner"}
          scannedCount={accepted}
          progressLabel={dispatchMetrics?.label}
          progressComplete={dispatchMetrics?.allDone}
          feedback={last}
          onClose={() => setCameraOpen(false)}
          onCode={(value) => {
            submit(value);
          }}
        />
      )}
    </div>
  );
}
