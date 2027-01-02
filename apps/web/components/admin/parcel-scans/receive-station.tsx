"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { SCAN_MATCH_LABELS, type ParcelResolveResult, type ParcelView, type ReceiveParcelInput } from "@clothing-brand/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Camera, CheckCircle2, ChevronDown, ChevronUp, CloudOff, History, PackageOpen, Plus, ScanLine, X, XCircle, Zap } from "lucide-react";
import { invalidateOrderQueries, orderKeys } from "@/components/admin/orders/order-domain";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { ApiError, getErrorMessage } from "@/lib/api-client";
import { getOrderExceptions, getOrderStats } from "@/lib/api/admin-orders";
import * as scansApi from "@/lib/api/parcel-scans";
import { formatCount, formatPrice, formatStoreDate, orderStatusLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CameInsteadPicker } from "./came-instead-picker";
import { CameraScanner } from "./camera-scanner";
import { CountedSinceQuestion } from "./counted-since-question";
import { ParcelHeader, ParcelHistory } from "./parcel-card";
import { Counts, EMPTY, FINDINGS, Feedback, View, keptLikely, capOf, countedGood, validate, summarise, FormState, emptyForm } from "./receive-model";
import { Stepper, NotDeliveredPanel, MoneyPanel, UnknownCode, CorrectionDialog } from "./receive-panels";
import { ScannerBar } from "./scanner-bar";
import { useScannerSound, useScannerVoice, type ScannerTone } from "./scanner-sound";
import { useWedgeScanner } from "./use-wedge-scanner";
import { UiText } from "@/components/ui/ui-text";

/**
 * Returns in — receive and inspect, one parcel at a time (docs/ORDER_OPERATIONS.md "Receive and inspect"). Scan any code
 * on the parcel (Steadfast's slip or QR, our label, the order number, a product, the customer's phone); the parcel opens
 * with every line. Say what came back — good, damaged, missing, wrong item, other — and, when the courier hasn't reported
 * it, whether the customer kept anything. One Confirm writes it all on the server; nothing is shown as done until the
 * server says so. A scan only opens a parcel: no return record is ever created by scanning.
 */

export function ReceiveStation() {
  const queryClient = useQueryClient();
  const sound = useScannerSound();
  const voice = useScannerVoice();
  const speak = voice.speak;
  const inputRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [view, setView] = useState<View>({ kind: "idle" });
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [lastCode, setLastCode] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [online, setOnline] = useState(true);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [held, setHeld] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(() => emptyForm(null));
  const [saving, setSaving] = useState(false);
  const [correcting, setCorrecting] = useState<string | null>(null);
  const [expandedIssues, setExpandedIssues] = useState<Record<string, boolean>>({});
  const [sessionReceipts, setSessionReceipts] = useState<Array<{ orderId: string; orderNumber: string; customerName: string; summary: string }>>([]);
  const [sessionOpen, setSessionOpen] = useState(false);

  const { data: stats } = useQuery({ queryKey: orderKeys.stats, queryFn: getOrderStats, refetchInterval: 60_000 });
  const { data: summary } = useQuery({ queryKey: ["parcel-scan-summary"], queryFn: scansApi.dispatchSummary, refetchInterval: 60_000 });
  const { data: exceptions } = useQuery({ queryKey: [...orderKeys.stats, "exceptions"], queryFn: ({ signal }) => getOrderExceptions({ signal }), refetchInterval: 60_000 });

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

  const say = useCallback(
    (tone: ScannerTone, text: string, spoken?: string) => {
      sound.play(tone);
      setFeedback({ tone: tone === "scan" || tone === "success" ? "ok" : tone === "duplicate" ? "warn" : "error", text });
      if (spoken) speak(spoken);
    },
    [sound, speak],
  );

  const dirty = useMemo(() => {
    if (view.kind !== "parcel") return false;
    return Object.values(form.lines).some((l) => l.kept || l.good || l.damaged || l.missing || l.wrong || l.other || l.note) || Boolean(form.money.actual) || Boolean(form.note);
  }, [form, view]);

  const openParcel = useCallback(async (orderId: string, scanned: string | null, matchedBy: ParcelResolveResult["matchedBy"]) => {
    const parcel = await scansApi.getParcel(orderId);
    setForm(emptyForm(parcel));
    setExpandedIssues({});
    setView({ kind: "parcel", parcel, code: scanned, matchedBy });
    return parcel;
  }, []);

  // On a phone the parcel opens below the scanner and the counts: bring it into view so the operator sees what to count
  // without scrolling. The scanner input keeps focus (a wedge scanner still types into it).
  const openedId = view.kind === "parcel" ? view.parcel.orderId : null;
  useEffect(() => {
    if (!openedId || !window.matchMedia("(max-width: 767px)").matches) return;
    requestAnimationFrame(() => document.querySelector('[data-testid="parcel-card"]')?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [openedId]);

  /** A scan of one of the open parcel's own products counts one unit good — inspection by scanning each item. */
  const countItem = useCallback(
    (raw: string, parcel: ParcelView) => {
      const line = parcel.lines.find((l) => l.sku.toLowerCase() === raw.trim().toLowerCase());
      if (!line || parcel.receive.mode === "NOTHING") return false;
      const cur = form.lines[line.orderItemId] ?? EMPTY;
      const cap = capOf(line, cur, parcel);
      const used = cur.good + cur.damaged + cur.missing + cur.wrong + cur.other;
      if (used >= cap) {
        say("duplicate", `All ${cap} of ${line.name} are already counted`, "Already counted");
        return true;
      }
      setForm((f) => ({ ...f, lines: { ...f.lines, [line.orderItemId]: { ...cur, good: cur.good + 1 } } }));
      say("scan", `${line.name}: ${cur.good + 1} good`, `${cur.good + 1} good`);
      return true;
    },
    [form.lines, say],
  );

  const handleCode = useCallback(
    async (raw: string, opts: { force?: boolean } = {}) => {
      const value = raw.trim();
      if (!value) return;
      setCode("");
      setLastCode(value);
      if (view.kind === "parcel" && countItem(value, view.parcel)) return;
      if (!dirty) setView({ kind: "loading", code: value });
      setFeedback({ tone: "busy", text: `Looking up ${value}…` });
      try {
        const result = await scansApi.resolveCode(value, "RETURN");
        if (view.kind === "parcel" && result.kind === "ORDER" && result.orderId === view.parcel.orderId) {
          say("duplicate", `${view.parcel.orderNumber} is already open`, "Already open");
          return;
        }
        if (dirty && !opts.force) {
          // Another parcel scanned with unsaved entries: hold it, keep what was typed (a wrong parcel is never opened silently).
          setHeld(value);
          say("invalid", `Unsaved entries for ${view.kind === "parcel" ? view.parcel.orderNumber : "this parcel"} — save or discard them first`, "Unsaved entries");
          return;
        }
        setHeld(null);
        if (result.kind === "ORDER" && result.orderId) {
          const parcel = await openParcel(result.orderId, value, result.matchedBy);
          if (parcel.receive.mode === "NOTHING") say("duplicate", `${parcel.orderNumber}: ${parcel.receive.message}`, "Already received");
          else if (parcel.receive.mode === "NOT_DELIVERED") say("invalid", `${parcel.orderNumber}: marked delivered, but it's here — check it`, "Marked delivered. Check it");
          else if ((parcel.reportedIssues ?? []).length > 0) say("scan", `${parcel.orderNumber}: customer reported ${parcel.reportedIssues.map((i) => i.kindLabel.toLowerCase()).join(", ")}`, "Warning, customer reported a problem. Check the item");
          else if (keptLikely(parcel) !== null) say("scan", `${parcel.orderNumber} · ${parcel.customerName}`, "Warning, customer likely kept an item");
          else say("scan", `${parcel.orderNumber} · ${parcel.customerName}`, "Parcel opened");
        } else if (result.kind === "CANDIDATES") {
          setView({ kind: "candidates", result });
          say("duplicate", result.message, "Multiple parcels found");
        } else {
          setView({ kind: "unknown", result });
          say("unknown", result.message, "Unknown code");
        }
      } catch (err) {
        setView({ kind: "idle" });
        say("failed", getErrorMessage(err, "Couldn't look that code up — check the connection and scan again"), "Lookup failed");
      }
    },
    [countItem, dirty, openParcel, say, view],
  );

  useWedgeScanner({ inputRef, onType: (ch) => setCode((c) => c + ch), onScan: (c) => void handleCode(c), paused: cameraOpen || correcting !== null });

  // Keep the scan box focused when nothing else is being used, so the next parcel can always be scanned.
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

  async function pick(orderId: string) {
    try {
      const p = await openParcel(orderId, view.kind === "candidates" ? view.result.code : null, view.kind === "candidates" ? view.result.matchedBy : null);
      say("scan", `${p.orderNumber} · ${p.customerName}`);
    } catch (err) {
      say("failed", getErrorMessage(err, "Couldn't open that parcel"));
    }
  }

  const parcel = view.kind === "parcel" ? view.parcel : null;
  const plan = parcel ? validate(parcel, form) : null;

  async function confirm(opts: { scanNext?: boolean } = {}) {
    if (!parcel || !plan?.ok) return;
    if (opts.scanNext) sound.unlock();
    const input: ReceiveParcelInput = {
      orderId: parcel.orderId,
      version: parcel.version,
      code: view.kind === "parcel" ? view.code : null,
      ...(parcel.receive.mode === "DECIDE_OUTCOME" && form.outcome ? { outcome: form.outcome } : {}),
      lines: parcel.lines.map((l) => {
        const c = form.lines[l.orderItemId] ?? EMPTY;
        const cameInstead = c.wrong > 0 ? c.instead.map(({ variantId, quantity, damaged }) => ({ variantId, quantity, damaged })) : [];
        return {
          orderItemId: l.orderItemId,
          kept: c.kept,
          good: c.good,
          damaged: c.damaged,
          missing: c.missing,
          wrong: c.wrong,
          other: c.other,
          ...(cameInstead.length ? { cameInstead } : {}),
          note: c.note.trim() || null,
        };
      }),
      ...(countedGood(parcel, form) > 0 && form.alreadyCounted !== null ? { alreadyCounted: form.alreadyCounted } : {}),
      ...(plan.money ? { money: plan.money } : {}),
      ...(plan.notDelivered ? { notDelivered: plan.notDelivered } : {}),
      note: form.note.trim() || null,
    };
    setSaving(true);
    setFeedback({ tone: "busy", text: `Saving ${parcel.orderNumber}…` });
    try {
      const res = await scansApi.receiveParcel(input);
      const lineSummary = summarise(res.receipt.lines);
      invalidateOrderQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["parcel-scan-summary"] });
      setSessionReceipts((prev) => [
        { orderId: res.parcel.orderId, orderNumber: res.parcel.orderNumber, customerName: res.parcel.customerName, summary: lineSummary },
        ...prev.filter((r) => r.orderId !== res.parcel.orderId),
      ].slice(0, 20));
      say("success", `${res.parcel.orderNumber} received${res.replayed ? " (already saved)" : ""} — ${lineSummary}. Scan the next parcel.`, "Receipt saved");
      toast.success(`${res.parcel.orderNumber} received`);
      setView({ kind: "idle" });
      if (opts.scanNext) {
        setCameraOpen(true);
      } else {
        inputRef.current?.focus();
      }
    } catch (err) {
      const code = err instanceof ApiError ? (err.details as { code?: string } | undefined)?.code : undefined;
      say("failed", err instanceof ApiError && err.status > 0 ? getErrorMessage(err, "Not saved") : "Not saved — the connection dropped. Check it and press Confirm again; it will be saved once.", "Not saved");
      if (code === "PARCEL_CHANGED" || code === "NOTHING_TO_RECEIVE") {
        const fresh = await scansApi.getParcel(parcel.orderId).catch(() => null);
        if (fresh) setView({ kind: "parcel", parcel: fresh, code: view.kind === "parcel" ? view.code : null, matchedBy: view.kind === "parcel" ? view.matchedBy : null });
      }
    } finally {
      setSaving(false);
    }
  }

  const setLine = (id: string, patch: Partial<Counts>) => setForm((f) => ({ ...f, lines: { ...f.lines, [id]: { ...(f.lines[id] ?? EMPTY), ...patch } } }));

  /** 1-tap fast-path for standard full returns where every item came back intact. */
  const fillFullReturnAllGood = useCallback(() => {
    if (!parcel || parcel.receive.mode === "NOTHING") return;
    sound.unlock();
    setForm((f) => ({
      ...f,
      outcome: parcel.receive.mode === "DECIDE_OUTCOME" ? "FULL_RETURN" : f.outcome,
      lines: Object.fromEntries(
        parcel.lines.map((l) => {
          const cur = f.lines[l.orderItemId] ?? EMPTY;
          const kept = parcel.receive.mode === "DECIDE_OUTCOME" ? 0 : cur.kept;
          const next = { ...EMPTY, kept, note: cur.note };
          return [l.orderItemId, { ...next, good: capOf(l, next, parcel) }];
        }),
      ),
    }));
    say("scan", `${parcel.orderNumber}: marked full return · all good — press Confirm (Ctrl+Enter)`, "All good, ready to confirm");
  }, [parcel, say, sound]);

  // Ctrl+Enter / Cmd+Enter confirms the open receipt when valid, so fast desktop / keyboard operators don't need to scroll.
  const confirmRef = useRef<() => void>(() => {});
  confirmRef.current = () => {
    if (parcel && plan?.ok && !saving && online) void confirm();
  };
  useEffect(() => {
    if (!parcel || cameraOpen || correcting !== null) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        confirmRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [parcel, cameraOpen, correcting]);

  // What is waiting to be received, by kind — only the ones with something in them, so the scanner stays near the top.
  // Partly delivered parcels are received here too (the receipt reconciles them), so they are counted with the rest.
  const queueCount = (id: string) => stats?.queueCounts?.[id as keyof NonNullable<typeof stats>["queueCounts"]] ?? 0;
  const queues = [
    { id: "comingBack", label: "Coming back", n: queueCount("comingBack"), href: "/admin/orders?f.queue=comingBack" },
    { id: "partialToReconcile", label: "Partly delivered", n: exceptions?.exceptions.partialToReconcile.count ?? 0, href: "/admin/orders?f.exception=partialToReconcile" },
    { id: "inspectionPending", label: "To inspect", n: queueCount("inspectionPending"), href: "/admin/orders?f.queue=inspectionPending" },
    { id: "scanDiscrepancy", label: "Discrepancy", n: queueCount("scanDiscrepancy"), href: "/admin/orders?f.queue=scanDiscrepancy" },
    { id: "returnOverdue", label: "Return overdue", n: queueCount("returnOverdue"), href: "/admin/orders?f.queue=returnOverdue" },
    { id: "deliveredUnpaid", label: "Delivered, COD 0", n: queueCount("deliveredUnpaid"), href: "/admin/orders?f.queue=deliveredUnpaid" },
  ].filter((q) => q.n > 0);

  return (
    <div className="mt-4 space-y-4">
      <ScannerBar
        mode="RETURN"
        ready={focused}
        online={online}
        lastCode={lastCode}
        sound={sound.enabled}
        onSound={sound.setEnabled}
        voice={voice.enabled}
        voiceSupported={voice.supported}
        onVoice={voice.setEnabled}
      />

      {/* Primary scan card first so mobile operators reach the camera button immediately without scrolling. */}
      <div className="ui-card space-y-3 p-4 sm:p-5">
        {/* Phones: primary thumb-friendly camera button first for fast daily Returns In scanning. */}
        <Button
          type="button"
          variant="primary"
          className="h-12 w-full rounded-xl text-base font-semibold sm:hidden"
          onClick={() => {
            sound.unlock();
            setCameraOpen(true);
          }}
          data-testid="receive-open-camera-mobile"
        >
          <Camera size={19} aria-hidden="true" />
          Scan returned parcel{sessionReceipts.length > 0 ? ` (${sessionReceipts.length} done)` : ""}
        </Button>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sound.unlock();
            void handleCode(code);
          }}
          className="flex gap-2"
        >
          <label className="relative block min-w-0 flex-1">
            <span className="sr-only"><UiText>Scan any code on the parcel, or type an order number or phone</UiText></span>
            <ScanLine size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
            <Input
              ref={inputRef}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder="Scan, or type order no. / phone"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              enterKeyHint="go"
              className="!h-12 pl-10 text-base"
              data-testid="receive-scan-input"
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
          data-testid="receive-feedback"
          data-tone={feedback?.tone ?? ""}
          className={cn(
            "mt-3 flex min-h-[44px] items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium",
            !feedback && "bg-surface-muted text-fg-muted",
            feedback?.tone === "ok" && "bg-success-soft text-success-fg",
            feedback?.tone === "warn" && "bg-warning-soft text-warning-fg",
            feedback?.tone === "error" && "bg-danger-soft text-danger-fg",
            feedback?.tone === "busy" && "bg-info-soft text-info-fg",
          )}
        >
          {feedback?.tone === "ok" && <CheckCircle2 size={16} aria-hidden="true" />}
          {feedback?.tone === "warn" && <AlertTriangle size={16} aria-hidden="true" />}
          {feedback?.tone === "error" && <XCircle size={16} aria-hidden="true" />}
          <span><UiText>{feedback?.text ?? "Scan any code on the returned parcel. Nothing changes until you confirm what came back."}</UiText></span>
        </div>
        {!online && (
          <p className="mt-2 flex items-center gap-2 text-xs text-info-fg">
            <CloudOff size={13} aria-hidden="true" /> <UiText>Offline — a receipt is saved only when the server confirms it.</UiText>
          </p>
        )}
        {held && parcel && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-warning-line bg-warning-soft px-3.5 py-2.5 text-sm text-warning-fg" data-testid="held-scan">
            <span className="min-w-0 flex-1">
              You scanned <span className="font-mono">{held}</span> while {parcel.orderNumber} has unsaved entries.
            </span>
            <Button size="sm" variant="outline" onClick={() => setHeld(null)}>
              Keep editing
            </Button>
            <Button size="sm" variant="destructive" onClick={() => void handleCode(held, { force: true })}>
              Discard and open it
            </Button>
          </div>
        )}
      </div>

      {sessionReceipts.length > 0 && (
        <section className="ui-card px-3.5 py-2.5" aria-label="Received in this session" data-testid="session-receipts">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-fg">
              <History size={14} className="text-success-fg" aria-hidden="true" />
              This session: {formatCount(sessionReceipts.length)} parcel{sessionReceipts.length === 1 ? "" : "s"} received
            </span>
            <button
              type="button"
              onClick={() => setSessionOpen((v) => !v)}
              aria-expanded={sessionOpen}
              className="flex items-center gap-1 text-xs font-medium text-fg-muted hover:text-fg"
              data-testid="toggle-session-receipts"
            >
              {sessionOpen ? "Hide" : "Recent"}
              {sessionOpen ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
            </button>
          </div>
          {sessionOpen && (
            <ul className="mt-2 max-h-48 divide-y divide-line-subtle overflow-y-auto border-t border-line-subtle pt-1">
              {sessionReceipts.map((r) => (
                <li key={r.orderId} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                  <div className="min-w-0">
                    <span className="font-medium text-fg">{r.orderNumber}</span>
                    <span className="text-fg-muted"> · {r.customerName}</span>
                    <p className="truncate text-fg-subtle">{r.summary}</p>
                  </div>
                  <Button type="button" size="sm" variant="ghost" className="h-8 shrink-0 px-2.5 text-xs" onClick={() => void pick(r.orderId)}>
                    Reopen
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {(summary || queues.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {summary && (
            <Link href="/admin/orders/returns-history" className="rounded-full bg-surface px-3 py-1.5 text-fg-muted ring-1 ring-line-subtle hover:text-fg hover:ring-line-strong" data-testid="receive-today-summary">
              Today: {formatCount(summary.receivedBackToday)} received back · {formatCount(summary.handedOverToday)} handed over
              <span className="ml-1.5 font-medium text-fg"><UiText>History →</UiText></span>
            </Link>
          )}
          {queues.map((q) => (
            <Link key={q.id} href={q.href} className="rounded-full bg-surface px-3 py-1.5 text-fg ring-1 ring-line-subtle hover:ring-line-strong">
              <UiText>{q.label}</UiText> <span className="tabular-nums text-fg-subtle">{formatCount(q.n)}</span>
            </Link>
          ))}
        </div>
      )}

      {view.kind === "loading" && <div className="h-48 rounded-2xl ui-skeleton" aria-hidden="true" />}

      {view.kind === "candidates" && (
        <section className="ui-card p-4 sm:p-5" aria-label="Parcels this code may belong to" data-testid="candidates">
          <h2 className="ui-subheading">
            {view.result.product ? `${view.result.product.name} (${view.result.product.sku})` : SCAN_MATCH_LABELS[view.result.matchedBy ?? "PHONE"]} — which parcel is in your hand?
          </h2>
          <p className="mt-0.5 text-xs text-fg-muted"><UiText>Check the name and area on the label. Nothing is chosen for you.</UiText></p>
          <ul className="mt-3 divide-y divide-line-subtle">
            {view.result.candidates.map((c) => (
              <li key={c.orderId} className="flex flex-wrap items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-fg">
                    {c.orderNumber} <span className="font-normal text-fg-muted">· {c.customerName}</span>
                  </p>
                  <p className="text-xs text-fg-muted">
                    {c.area} · {formatPrice(c.total)} · {formatStoreDate(c.createdAt)} · {orderStatusLabel(c.status).toLowerCase()}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => void pick(c.orderId)} data-testid="candidate-pick">
                  This one
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {view.kind === "unknown" && <UnknownCode code={view.result.code} onOpened={(id) => void openParcel(id, view.result.code, "ALIAS")} onSay={say} />}

      {view.kind === "idle" && (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-line px-6 py-10 text-center max-sm:px-4">
          <PackageOpen size={28} className="text-fg-subtle" aria-hidden="true" />
          <p className="mt-2 text-sm font-medium text-fg"><UiText>Ready for the next parcel</UiText></p>
          <p className="mt-1 max-w-sm text-xs text-fg-muted"><UiText>The Steadfast slip barcode, its QR, our label, the order number or the customer&apos;s phone all work. No return request is needed.</UiText></p>
        </div>
      )}

      {parcel && plan && (
        <section className="ui-card scroll-mt-32 space-y-4 p-4 sm:p-5" aria-label={`Parcel ${parcel.orderNumber}`} data-testid="parcel-card">
          <ParcelHeader parcel={parcel} />
          {view.kind === "parcel" && view.matchedBy && <p className="text-xs text-fg-subtle">Opened by: {SCAN_MATCH_LABELS[view.matchedBy]}</p>}

          {parcel.receive.mode === "NOT_DELIVERED" ? (
            <NotDeliveredPanel parcel={parcel} form={form} setForm={setForm} />
          ) : (
          <div
            className={cn(
              "rounded-xl px-3.5 py-2.5 text-sm",
              parcel.receive.mode === "NOTHING"
                ? "bg-surface-muted text-fg-muted"
                : parcel.receive.mode === "INSPECT"
                  ? "bg-info-soft text-info-fg"
                  : "bg-warning-soft text-warning-fg",
            )}
            data-testid="receive-mode"
            data-mode={parcel.receive.mode}
          >
            {parcel.receive.message}
          </div>
          )}

          {keptLikely(parcel) !== null && (
            <Alert variant="warning" title="The customer probably kept something" data-testid="kept-likely">
              The courier collected {formatPrice(keptLikely(parcel)!)} — at least one item&apos;s price, more than a delivery charge. Say which items the customer kept; only what is in your hand goes back into stock.
            </Alert>
          )}
          {parcel.receive.mode !== "NOTHING" && keptLikely(parcel) === null && (
            <div className="ui-inset flex flex-wrap items-center justify-between gap-2 bg-surface-muted/60 px-3.5 py-2.5" data-testid="fast-path-bar">
              <p className="text-xs text-fg-muted">
                {parcel.receive.mode === "DECIDE_OUTCOME"
                  ? "Whole parcel came back intact?"
                  : "Every awaiting item came back intact?"}
              </p>
              <Button type="button" size="sm" variant="secondary" className="gap-1.5" onClick={fillFullReturnAllGood} data-testid="fast-full-return-good">
                <Zap size={14} aria-hidden="true" />
                {parcel.receive.mode === "DECIDE_OUTCOME" ? "Full return · all good" : "Mark all good"}
              </Button>
            </div>
          )}

          {parcel.receive.mode === "DECIDE_OUTCOME" && (
            <fieldset>
              <legend className="text-sm font-semibold text-fg"><UiText>Did the customer keep anything?</UiText></legend>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    { v: "FULL_RETURN", t: "Kept nothing", d: "The whole parcel came back. The order is cancelled — no SMS to the customer." },
                    { v: "PARTIAL", t: "Kept some", d: "What they kept stays sold. Say how many of each below." },
                  ] as const
                ).map((o) => (
                  <button
                    key={o.v}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, outcome: o.v, lines: o.v === "FULL_RETURN" ? Object.fromEntries(Object.entries(f.lines).map(([k, l]) => [k, { ...l, kept: 0 }])) : f.lines }))}
                    aria-pressed={form.outcome === o.v}
                    data-testid={`outcome-${o.v.toLowerCase()}`}
                    className={cn("rounded-xl border px-3.5 py-3 text-left transition-colors", form.outcome === o.v ? "border-accent bg-accent/5 ring-1 ring-accent" : "border-line hover:border-line-strong")}
                  >
                    <span className="block text-sm font-semibold text-fg">{o.t}</span>
                    <span className="mt-0.5 block text-xs text-fg-muted">{o.d}</span>
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="ui-subheading"><UiText>What&apos;s in the parcel</UiText></h3>
              {parcel.receive.mode !== "NOTHING" && (
                <Button size="sm" variant="ghost" onClick={() => setForm((f) => ({ ...f, lines: Object.fromEntries(parcel.lines.map((l) => { const c = f.lines[l.orderItemId] ?? EMPTY; return [l.orderItemId, { ...EMPTY, kept: c.kept, note: c.note, good: capOf(l, c, parcel) }]; })) }))} data-testid="all-good">
                  All came back good
                </Button>
              )}
            </div>
            <p className="text-xs text-fg-muted"><UiText>Only good units go back on sale. Scanning an item&apos;s own barcode counts it good.</UiText></p>
            <ul className="mt-2 divide-y divide-line-subtle">
              {parcel.lines.map((l) => {
                const c = form.lines[l.orderItemId] ?? EMPTY;
                const cap = capOf(l, c, parcel);
                const used = c.good + c.damaged + c.missing + c.wrong + c.other;
                const over = used > cap;
                const showKept = parcel.receive.mode === "RECONCILE" || (parcel.receive.mode === "DECIDE_OUTCOME" && form.outcome === "PARTIAL");
                return (
                  <li key={l.orderItemId} className="py-3" data-testid="receive-line">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-fg">{l.name}</p>
                        <p className="text-xs text-fg-muted">
                          <span className="font-mono">{l.sku}</span>
                          {[l.size, l.color].filter(Boolean).length ? ` · ${[l.size, l.color].filter(Boolean).join(", ")}` : ""}
                        </p>
                        <p className="mt-0.5 text-xs text-fg-subtle">
                          Sent {l.ordered} · delivered {l.delivered} · returned {l.returned} · received {l.received}
                        </p>
                      </div>
                      {parcel.receive.mode !== "NOTHING" && (
                        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums", over ? "bg-danger-100 text-danger-fg" : used === cap && cap > 0 ? "bg-success-100 text-success-fg" : "bg-surface-hover text-fg")} data-testid="line-accounted">
                          {used} / {cap}
                        </span>
                      )}
                    </div>
                    {parcel.receive.mode !== "NOTHING" && (() => {
                      const hasIssue = c.damaged > 0 || c.missing > 0 || c.wrong > 0 || c.other > 0;
                      const showIssues = Boolean(expandedIssues[l.orderItemId]) || hasIssue;
                      return (
                        <>
                          <div className={cn("mt-2 grid gap-2 sm:grid-cols-3 lg:grid-cols-6", showKept || showIssues ? "grid-cols-2" : "grid-cols-1")}>
                            {showKept && <Stepper label="Kept by customer" hint="Stays sold" value={c.kept} max={l.ordered - l.received} onChange={(v) => setLine(l.orderItemId, { kept: v })} testId="kept" />}
                            {FINDINGS.map((f) => (
                              <div key={f.key} className={cn(f.key !== "good" && !showIssues && "hidden sm:block")}>
                                <Stepper label={f.label} hint={f.hint} value={c[f.key]} max={999} onChange={(v) => setLine(l.orderItemId, { [f.key]: v })} testId={f.key} />
                              </div>
                            ))}
                          </div>
                          {!showIssues && (
                            <button
                              type="button"
                              onClick={() => setExpandedIssues((prev) => ({ ...prev, [l.orderItemId]: true }))}
                              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-fg-muted underline-offset-2 hover:text-fg hover:underline sm:hidden"
                              data-testid="expand-line-issues"
                            >
                              <Plus size={13} aria-hidden="true" />
                              <UiText>Report issue (damaged / missing / wrong)</UiText>
                            </button>
                          )}
                          {c.wrong > 0 && <CameInsteadPicker wrong={c.wrong} itemName={l.name} value={c.instead} onChange={(instead) => setLine(l.orderItemId, { instead })} />}
                          {(c.wrong > 0 || c.other > 0) && (
                            <Input
                              className="mt-2"
                              placeholder={c.wrong ? "Not ours? Describe what came back…" : "What did you find?"}
                              value={c.note}
                              maxLength={300}
                              onChange={(e) => setLine(l.orderItemId, { note: e.target.value })}
                              aria-label={`Note for ${l.name}`}
                            />
                          )}
                          {over && <p className="mt-1 text-xs text-danger-fg">Only {cap} can come back — you entered {used}.</p>}
                        </>
                      );
                    })()}
                  </li>
                );
              })}
            </ul>
          </div>

          {parcel.countedSince && countedGood(parcel, form) > 0 && (
            <CountedSinceQuestion at={parcel.countedSince.at} parcels={1} units={countedGood(parcel, form)} value={form.alreadyCounted} onChange={(alreadyCounted) => setForm((f) => ({ ...f, alreadyCounted }))} />
          )}

          {parcel.receive.mode !== "NOTHING" && parcel.receive.mode !== "NOT_DELIVERED" && parcel.money && <MoneyPanel parcel={parcel} form={form} setForm={setForm} plan={plan} />}

          {parcel.receive.mode !== "NOTHING" && (
            <>
              <Textarea placeholder="Note for the timeline (optional)" value={form.note} maxLength={500} rows={2} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} aria-label="Receipt note" />
              {plan.problem && <p className="text-sm text-warning-fg" data-testid="receive-problem">{plan.problem}</p>}
              <div className="sticky bottom-[var(--call-lift,0px)] -mx-4 flex gap-2 border-t border-line bg-surface px-4 py-3 sm:static sm:mx-0 sm:flex-wrap sm:border-0 sm:bg-transparent sm:p-0">
                <Button className="min-h-[48px] flex-1 gap-1.5 sm:hidden" disabled={!plan.ok || saving || !online} loading={saving} onClick={() => void confirm({ scanNext: true })} data-testid="confirm-and-scan-next">
                  <Camera size={16} aria-hidden="true" />
                  Confirm &amp; next
                </Button>
                {/* Phones: confirm and stay here (the wide-screen button below is hidden on a phone). */}
                <Button className="min-h-[48px] shrink-0 sm:hidden" variant="outline" disabled={!plan.ok || saving || !online} loading={saving} onClick={() => void confirm()} data-testid="confirm-receipt-phone">
                  Confirm
                </Button>
                <Button className="hidden min-h-[48px] sm:inline-flex" disabled={!plan.ok || saving || !online} loading={saving} onClick={() => void confirm()} data-testid="confirm-receipt">
                  Physically received — confirm (Ctrl+Enter)
                </Button>
                {/* Phones: one row — Cancel shrinks to its icon. */}
                <Button className="min-h-[48px] shrink-0 px-3 sm:px-4" variant="outline" aria-label="Cancel" onClick={() => { setView({ kind: "idle" }); setHeld(null); }}>
                  <X size={18} aria-hidden="true" className="sm:hidden" />
                  <span className="hidden sm:inline"><UiText>Cancel</UiText></span>
                </Button>
              </div>
            </>
          )}

          <details className="ui-inset px-3.5 py-2.5">
            <summary className="cursor-pointer text-sm font-medium text-fg"><UiText>History of this parcel</UiText></summary>
            <div className="mt-2">
              <ParcelHistory parcel={parcel} onCorrect={(id) => setCorrecting(id)} />
            </div>
          </details>
        </section>
      )}

      {cameraOpen && (
        <CameraScanner
          title="Returns in scanner"
          feedback={feedback}
          onClose={() => setCameraOpen(false)}
          onCode={(value) => {
            setCameraOpen(false);
            void handleCode(value);
          }}
        />
      )}
      {correcting && parcel && (
        <CorrectionDialog
          parcel={parcel}
          receiptId={correcting}
          onClose={() => setCorrecting(null)}
          onDone={(fresh) => {
            setCorrecting(null);
            setView({ kind: "parcel", parcel: fresh, code: view.kind === "parcel" ? view.code : null, matchedBy: view.kind === "parcel" ? view.matchedBy : null });
            invalidateOrderQueries(queryClient);
            say("success", `${fresh.orderNumber}: receipt corrected`);
          }}
          onError={(msg) => say("failed", msg)}
        />
      )}
    </div>
  );
}
