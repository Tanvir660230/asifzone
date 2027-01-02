"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useUrlState } from "@/hooks/use-url-state";
import { urlParam } from "@/lib/url-state";
import { callerOrderToOpen, orderToConfirmAfterCall } from "@/lib/admin/caller-order";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { AlertTriangle, ChevronDown, GripVertical, Grid3x3, Mic, MicOff, Moon, PanelRight, Phone, PhoneIncoming, PhoneOff, PictureInPicture2, RotateCcw, WifiOff, X } from "lucide-react";
import { PHONE_CALL_RESULT_LABELS } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "@/hooks/use-media-query";
import type { CallState } from "./softphone-provider";
import { CallScript } from "./call-script";
import { CallerCardPanel, CallerCardSkeleton } from "./caller-card-panel";
import { CallNoteField } from "./call-note-field";
import { CallOutcomeQuick } from "./call-outcome-quick";
import { CallAbout, orderOfCall } from "./call-about";
import { itemsInShort } from "@/lib/admin/call-items";
import { UnansweredMessage } from "./unanswered-message";
import { useDockDrag } from "./use-dock-drag";
import { useOrderOnScreen, useShellCovered } from "./call-surface";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/** A laptop can float the call card instead of giving it a column (the column is the default). */
const FLOAT_KEY = "softphone.float";

/** The shell's column for the call on a laptop or desktop (app/admin/(shell)/layout.tsx): the call sits beside the page,
 * which narrows to make room, instead of floating over it. globals.css moves drawers left of it while it is open. */
export const CALL_RAIL_SLOT_ID = "call-rail-slot";

/** The orders list keeps its open drawer in `?open=` (use-orders-list-state.ts). */
const ORDER_DRAWER_URL = { open: urlParam.string() };

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];

function useElapsed(since?: number): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [since]);
  if (!since) return "";
  const s = Math.max(0, Math.floor((now - since) / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function statusText(call: CallState, elapsed: string): string {
  switch (call.phase) {
    case "late":
      return "Outside calling hours";
    case "connecting":
      return "Connecting…";
    case "ringing":
      return "Ringing…";
    case "incoming":
      return "Incoming call";
    case "active":
      return elapsed;
    case "ended":
      if (call.error && call.result !== "NO_ANSWER" && call.result !== "BUSY") return "Call failed";
      if (call.result && call.result !== "ANSWERED" && call.result !== "CANCELLED") return PHONE_CALL_RESULT_LABELS[call.result];
      return elapsed ? `Call ended · ${elapsed}` : "Call ended";
  }
}

/** "Rafi Ahmed" → "RA", "Test call" → "TC"; null for no name (the phone icon stands in). */
function initials(name?: string): string | null {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  return (parts[0]![0]! + (parts[1]?.[0] ?? "")).toUpperCase();
}


interface SoftphoneDockProps {
  call: CallState;
  onHangUp: () => void;
  onAnswer: () => void;
  onToggleMute: () => void;
  onTone: (tone: string) => void;
  onCallAnyway: () => void;
  onClose: () => void;
  /** Ring the same number again, once the call is over. */
  onCallAgain: () => void;
}

/**
 * The call in progress, never over the work. On a laptop or desktop it is a column of its own beside the page (the
 * shell's call slot): the page and any drawer — the order being confirmed — narrow to make room. On a phone or tablet
 * it floats above the tab bar, and once the customer picks up it shrinks to one slim bar (name, timer, mute, hang up)
 * so the order underneath stays usable; a tap opens it again.
 */
export function SoftphoneDock({ call, onHangUp, onAnswer, onToggleMute, onTone, onCallAnyway, onClose, onCallAgain }: SoftphoneDockProps) {
  const [keypad, setKeypad] = useState(false);
  const [frozen, setFrozen] = useState("");
  const [expanded, setExpanded] = useState(true);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const desktop = useMediaQuery("(min-width: 1024px)");
  // Calling mode covers the shell, column and all: the call floats above it there, or it would ring out of sight.
  const covered = useShellCovered();
  const drag = useDockDrag();
  const [floating, setFloating] = useState(false);
  useEffect(() => {
    try {
      setFloating(localStorage.getItem(FLOAT_KEY) === "1");
    } catch {
      /* the column */
    }
  }, []);
  const setFloat = (next: boolean) => {
    setFloating(next);
    if (!next) drag.reset();
    try {
      if (next) localStorage.setItem(FLOAT_KEY, "1");
      else localStorage.removeItem(FLOAT_KEY);
    } catch {
      /* not kept */
    }
  };
  const elapsed = useElapsed(call.phase === "active" ? call.answeredAt : undefined);
  useEffect(() => {
    if (elapsed) setFrozen(elapsed);
  }, [elapsed]);
  useEffect(() => {
    if (call.phase === "connecting") setFrozen("");
    // Ringing in, too late, or over: the whole card, it needs a decision. (Picked up: see below.)
    if (call.phase === "incoming" || call.phase === "late" || call.phase === "ended") setExpanded(true);
  }, [call.phase]);
  useEffect(() => setSlot(document.getElementById(CALL_RAIL_SLOT_ID)), []);

  // A customer ringing in and picked up while staff work the orders list: their order opens in the drawer beside the
  // call, once per call. Elsewhere nothing moves under the person (the card links the order), and an order already
  // open in the drawer stays.
  const pathname = usePathname();
  const [url, setUrl] = useUrlState(ORDER_DRAWER_URL, { history: "push" });
  // The order this call is about, and whether it is already on screen in full (its page, the list's drawer — opened by
  // itself for a customer ringing in on the orders list — or calling mode's card).
  const t = useUiWords();
  const talkingAbout = call.orderId ?? callerOrderToOpen(call.caller);
  const registered = useOrderOnScreen(talkingAbout);
  const orderShown = registered || (call.direction === "in" && pathname === "/admin/orders" && Boolean(talkingAbout));
  // Picked up: on a phone the slim bar — but only when that order is in front of the person. Otherwise the read-back
  // (items, size, amount, address) stays in the panel: losing it the moment the customer answers was the worst part.
  const shrunkFor = useRef<number | null>(null);
  useEffect(() => {
    if (call.phase !== "active" || !call.answeredAt || shrunkFor.current === call.answeredAt) return;
    shrunkFor.current = call.answeredAt;
    setExpanded(!orderShown);
  }, [call.phase, call.answeredAt, orderShown]);
  const openedFor = useRef<number | null>(null);
  // Closing after a saved outcome belongs to that ended call only: a new call (ringing in, or the dialer's next) cancels it.
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }, [call.phase, call.callId]);
  useEffect(() => () => void (closeTimer.current && clearTimeout(closeTimer.current)), []);
  const closeSoon = useCallback(
    (delayMs: number) => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
      closeTimer.current = setTimeout(onClose, delayMs);
    },
    [onClose],
  );
  // "Confirmed" can be tapped while still talking: the call goes on, and the panel closes once it is over.
  const [outcomeSaved, setOutcomeSaved] = useState(false);
  useEffect(() => setOutcomeSaved(false), [call.answeredAt]);
  const onOutcomeSaved = useCallback(
    (delayMs: number) => {
      setOutcomeSaved(true);
      if (call.phase === "ended") closeSoon(delayMs);
    },
    [call.phase, closeSoon],
  );
  useEffect(() => {
    if (call.phase === "ended" && outcomeSaved) closeSoon(1500);
  }, [call.phase, outcomeSaved, closeSoon]);
  useEffect(() => {
    if (call.direction !== "in" || call.phase !== "active" || !call.answeredAt || openedFor.current === call.answeredAt) return;
    const orderId = callerOrderToOpen(call.caller);
    if (!orderId || pathname !== "/admin/orders") return;
    openedFor.current = call.answeredAt;
    if (!url.open) setUrl({ open: orderId });
  }, [call.direction, call.phase, call.answeredAt, call.caller, pathname, url.open, setUrl]);

  // Keyboard: Alt+A answers, Alt+H hangs up or declines, Alt+M mutes — from anywhere in the admin, even mid-typing.
  // e.code, not e.key: Alt changes the typed character on a Mac.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      const ringingIn = call.phase === "incoming";
      const onLine = call.phase === "connecting" || call.phase === "ringing" || call.phase === "active";
      if (e.code === "KeyA" && ringingIn) onAnswer();
      else if (e.code === "KeyH" && (ringingIn || onLine)) onHangUp();
      else if (e.code === "KeyM" && call.phase === "active") onToggleMute();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [call.phase, onAnswer, onHangUp, onToggleMute]);

  if (typeof document === "undefined") return null;
  const rail = desktop && slot !== null && !floating && !covered;
  // Floating (phone, tablet, or a laptop that chose it): drag it by its handle anywhere on the screen.
  const bounds = <div ref={drag.boundsRef} aria-hidden="true" className="pointer-events-none fixed inset-x-2 bottom-2 top-[calc(env(safe-area-inset-top,0px)+0.5rem)]" />;
  const grip = (
    <span
      onPointerDown={drag.startDrag}
      onDoubleClick={drag.reset}
      title={t("Drag to move · double-click to put it back")}
      aria-hidden="true"
      className="flex shrink-0 cursor-grab touch-none items-center self-stretch px-0.5 text-fg-subtle active:cursor-grabbing"
    >
      <GripVertical size={16} />
    </span>
  );
  const live = call.phase !== "ended" && call.phase !== "late";
  const unreached = call.phase === "ended" && (call.result === "NO_ANSWER" || call.result === "BUSY");
  const failed = call.phase === "ended" && Boolean(call.error) && !unreached;
  const title = call.name ?? call.number;
  const about = orderOfCall(call.caller, call.orderId);
  const canCallAgain = call.phase === "ended" && call.number !== "Unknown";
  // Got through and the order still waits for its confirmation: say what happened right here.
  // Answered (still talking or just ended) and the order still waits for its confirmation: say what happened right here.
  const toConfirm = (call.phase === "active" || call.phase === "ended") && call.answeredAt ? orderToConfirmAfterCall(call.caller, call.orderId) : null;

  if (!rail && !expanded && live) {
    return createPortal(
      <>
      {bounds}
      <motion.section
        {...drag.motionProps}
        role="region"
        aria-label={t("Phone call")}
        className={cn("ui-floating fixed inset-x-3 bottom-[calc(49px+env(safe-area-inset-bottom,0px)+0.5rem)] z-call flex items-center gap-1.5 rounded-full py-1.5 pl-1.5 pr-1.5 sm:left-auto sm:right-4 sm:w-[24rem] lg:bottom-4", !drag.moved && "animate-pop-in")}
        data-testid="call-bar"
        data-call-bar=""
      >
        {grip}
        <button type="button" onClick={() => setExpanded(true)} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-full py-1 pl-1 text-left" aria-label={fill(t("Open the call with {name}"), { name: title })}>
          <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
            <span className="absolute inset-0 rounded-full bg-success-solid motion-safe:animate-ping opacity-60" />
            <span className="relative h-2.5 w-2.5 rounded-full bg-success-600" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold leading-tight text-fg">{title}</span>
            {about && about.items.length > 0 && <span className="block truncate text-xs leading-tight text-fg-muted">{itemsInShort(about.items)}</span>}
          </span>
          <span className="shrink-0 text-sm tabular-nums text-fg-muted">{call.phase === "active" ? elapsed : t(statusText(call, elapsed))}</span>
        </button>
        <Button
          variant="outline"
          size="icon"
          className="h-10 w-10 shrink-0 rounded-full aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-surface"
          onClick={onToggleMute}
          disabled={call.phase !== "active"}
          aria-pressed={call.muted}
          aria-label={t(call.muted ? "Unmute" : "Mute")}
        >
          {call.muted ? <MicOff size={16} /> : <Mic size={16} />}
        </Button>
        <Button variant="destructive" size="icon" className="h-10 w-10 shrink-0 rounded-full" onClick={onHangUp} aria-label={t(call.phase === "active" ? "Hang up" : "Cancel")}>
          <PhoneOff size={16} />
        </Button>
      </motion.section>
      </>,
      document.body,
    );
  }

  return createPortal(
    <>
    {!rail && bounds}
    <motion.section
      {...(rail ? {} : drag.motionProps)}
      role="region"
      aria-label={t("Phone call")}
      data-testid="call-panel"
      className={cn(
        "flex flex-col",
        rail
          ? "h-full w-[22rem] border-l border-line-subtle bg-surface overflow-hidden p-5 animate-slide-in-right xl:w-[24rem]"
          : cn("ui-floating fixed bottom-[calc(49px+env(safe-area-inset-bottom,0px)+0.75rem)] right-4 z-call max-h-[calc(100dvh-49px-env(safe-area-inset-bottom,0px)-1.5rem)] w-[min(22rem,calc(100vw-2rem))] p-4 pt-2 lg:bottom-4 lg:max-h-[calc(100dvh-2rem)]", !drag.moved && "animate-pop-in"),
      )}
    >
      {!rail && (
        // The handle: drag the card anywhere; double-click puts it back in its corner.
        <div
          onPointerDown={drag.startDrag}
          onDoubleClick={drag.reset}
          title={t("Drag to move · double-click to put it back")}
          className="-mx-4 -mt-2 mb-1 flex cursor-grab touch-none justify-center pb-1.5 pt-2 active:cursor-grabbing"
          data-testid="call-panel-handle"
        >
          <span className="h-1 w-9 rounded-full bg-accent/[0.15]" aria-hidden="true" />
          <span className="sr-only"><UiText>Drag to move the call</UiText></span>
        </div>
      )}
      <div className="flex items-center gap-3">
        {/* The person, as the order page shows them (initials), with the call's state as a small badge. While it rings,
            one soft ring breathes out from the avatar — the card's only motion. */}
        <span aria-hidden="true" className="relative shrink-0">
          {(call.phase === "ringing" || call.phase === "incoming") && (
            <span className="absolute inset-0 rounded-full bg-accent/20 motion-safe:animate-ping" />
          )}
          <span className="relative flex h-11 w-11 items-center justify-center rounded-full bg-accent/[0.06] text-sm font-semibold text-fg">
            {initials(call.name) ?? <Phone size={18} className="text-fg-muted" />}
          </span>
          <span
            className={cn(
              "absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full ring-2 ring-surface",
              failed ? "bg-danger-600 text-white" : unreached || call.phase === "late" ? "bg-warning-solid text-white" : live ? "bg-success-600 text-white" : "bg-ink-400 text-white",
            )}
          >
            {call.phase === "late" ? <Moon size={11} /> : call.phase === "incoming" ? <PhoneIncoming size={11} /> : failed || (!live && unreached) ? <PhoneOff size={11} /> : <Phone size={11} />}
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold leading-tight text-fg">{title}</p>
          <p aria-live="polite" className={cn("mt-0.5 truncate text-xs tabular-nums", failed ? "text-danger-fg" : unreached ? "text-warning-fg" : "text-fg-muted")}>
            {call.name && call.phase !== "active" ? `${call.number} · ` : ""}
            {call.phase === "active" ? (call.name ? call.number : t("On call")) : t(statusText(call, call.phase === "ended" ? frozen : elapsed))}
          </p>
        </div>
        {call.phase === "active" && <span className="shrink-0 text-lg font-semibold tabular-nums tracking-tight text-fg">{elapsed}</span>}
        {live && call.phase !== "incoming" && !rail && (
          <button type="button" onClick={() => setExpanded(false)} aria-label={t("Make the call smaller")} className="-mr-1 rounded-full p-1.5 text-fg-subtle transition-colors hover:bg-accent/[0.05] hover:text-fg">
            <ChevronDown size={18} />
          </button>
        )}
        {desktop && slot !== null && !covered && (
          <button
            type="button"
            onClick={() => setFloat(!floating)}
            aria-label={t(floating ? "Put the call back beside the page" : "Float the call over the page")}
            title={t(floating ? "Put it back beside the page" : "Float it (then drag it anywhere)")}
            className="-mr-1 rounded-full p-1.5 text-fg-subtle transition-colors hover:bg-accent/[0.05] hover:text-fg"
            data-testid="call-float-toggle"
          >
            {floating ? <PanelRight size={16} /> : <PictureInPicture2 size={16} />}
          </button>
        )}
        {!live && (
          <button type="button" onClick={onClose} aria-label={t("Close")} className="-mr-1 -mt-1 rounded-full p-1.5 text-fg-subtle transition-colors hover:bg-accent/[0.05] hover:text-fg">
            <X size={16} />
          </button>
        )}
      </div>

      {about && <CallAbout order={about} />}

      {/* The caller card while the call is live (both directions); scrolls inside the dock so the controls stay put. */}
      {(call.phase === "incoming" || call.phase === "connecting" || call.phase === "ringing" || call.phase === "active") && (
        <div className="-mx-4 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4">
          {/* Calling about an order: what to read back (items, size, amount, address) comes first, then who they are. */}
          {call.direction === "out" && call.orderId && (call.phase === "ringing" || call.phase === "active") && <CallScript orderId={call.orderId} />}
          {call.caller === undefined ? <CallerCardSkeleton /> : <CallerCardPanel card={call.caller} number={call.number} aboutId={about?.id} />}
        </div>
      )}

      {call.phase === "active" && (call.quality?.weakNetwork || call.quality?.micSilent) && (
        <ul className="mt-3 space-y-1 text-xs text-warning-fg" role="status">
          {call.quality.weakNetwork && (
            <li className="flex items-center gap-1.5">
              <WifiOff size={13} aria-hidden="true" /> <UiText>Weak internet — the customer may not hear you clearly.</UiText>
            </li>
          )}
          {call.quality.micSilent && (
            <li className="flex items-center gap-1.5">
              <AlertTriangle size={13} aria-hidden="true" /> <UiText>Your microphone is silent. Check it isn&apos;t muted on the headset.</UiText>
            </li>
          )}
        </ul>
      )}

      {call.phase === "late" && (
        <div className="mt-3 space-y-3">
          <p className="text-sm text-fg-muted"><UiText>It&apos;s late or early for the customer. Calls between 9 am and 9 pm get answered more often.</UiText></p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={onClose}>
              Not now
            </Button>
            <Button onClick={onCallAnyway}>
              <Phone size={16} aria-hidden="true" /> Call anyway
            </Button>
          </div>
        </div>
      )}

      {failed && (
        <div className="mt-3 space-y-2">
          <p className="text-sm text-fg-muted">{call.error}</p>
          <a href={`tel:${call.number}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-accent underline-offset-2 hover:underline">
            <Phone size={14} aria-hidden="true" /> <UiText>Call from phone instead</UiText>
          </a>
        </div>
      )}

      {/* Nobody picked up, busy, dropped: ring the same customer again without finding or typing anything. */}
      {canCallAgain && !toConfirm && (
        <Button variant={unreached || failed || call.direction === "in" ? "primary" : "outline"} className="mt-3 h-11 w-full shrink-0 rounded-full" onClick={onCallAgain} data-testid="call-again">
          <RotateCcw size={16} aria-hidden="true" /> {call.direction === "in" ? "Call back" : "Call again"}
        </Button>
      )}

      {/* Didn't get through: leave a message they can answer. */}
      {unreached && <UnansweredMessage number={call.number} orderId={call.orderId} />}

      {toConfirm && <CallOutcomeQuick key={toConfirm.id} order={toConfirm} since={call.answeredAt!} onSaved={onOutcomeSaved} />}
      {call.phase === "ended" && call.answeredAt && call.callId && <CallNoteField key={call.callId} callId={call.callId} />}

      {call.phase === "incoming" && (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button variant="destructive" className="h-11 rounded-full" onClick={onHangUp} aria-keyshortcuts="Alt+H" title={`${t("Decline")} (Alt+H)`}>
            <PhoneOff size={16} aria-hidden="true" /> Decline
          </Button>
          <Button className="h-11 rounded-full bg-success-600 hover:bg-success-700" onClick={onAnswer} aria-keyshortcuts="Alt+A" title={`${t("Answer")} (Alt+A)`}>
            <Phone size={16} aria-hidden="true" /> Answer
          </Button>
          <p className="col-span-2 hidden text-center text-xs text-fg-subtle lg:block">
            <kbd className="font-sans">Alt+A</kbd> {t("answer")} · <kbd className="font-sans">Alt+H</kbd> {t("decline")}
          </p>
        </div>
      )}

      {(call.phase === "connecting" || call.phase === "ringing" || call.phase === "active") && (
        <>
          {keypad && call.phase === "active" && (
            <div className="mt-3 grid grid-cols-3 gap-1.5" role="group" aria-label={t("Keypad")}>
              {KEYS.map((k) => (
                <Button key={k} variant="outline" size="sm" className="h-10 text-base tabular-nums" onClick={() => onTone(k)}>
                  {k}
                </Button>
              ))}
            </div>
          )}
          <div className="mt-4 flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              className="h-11 w-11 rounded-full aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-surface"
              onClick={onToggleMute}
              disabled={call.phase !== "active"}
              aria-pressed={call.muted}
              aria-label={t(call.muted ? "Unmute" : "Mute")}
              aria-keyshortcuts="Alt+M"
              title={`${t(call.muted ? "Unmute" : "Mute")} (Alt+M)`}
            >
              {call.muted ? <MicOff size={17} /> : <Mic size={17} />}
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-11 w-11 rounded-full aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-surface"
              onClick={() => setKeypad((k) => !k)}
              disabled={call.phase !== "active"}
              aria-pressed={keypad}
              aria-label={t("Keypad")}
              title={t("Keypad")}
            >
              <Grid3x3 size={17} />
            </Button>
            <Button variant="destructive" className="ml-auto h-11 flex-1 rounded-full" onClick={onHangUp} aria-keyshortcuts="Alt+H" title="Alt+H">
              <PhoneOff size={16} aria-hidden="true" /> {call.phase === "active" ? "Hang up" : "Cancel"}
            </Button>
          </div>
        </>
      )}
    </motion.section>
    </>,
    rail ? slot! : document.body,
  );
}
