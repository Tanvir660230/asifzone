"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { create } from "zustand";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Info, X, XCircle, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";
import { variants } from "@/lib/motion";
import { toastTopEdge } from "@/lib/toast-position";
import { IconButton } from "./icon-button";

type ToastVariant = "success" | "error" | "info" | "warning";

/** One button on the toast — "Undo" after a quick change. Clicking it dismisses the toast. */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
  action?: ToastAction;
  /** How many times the same message came in while it was showing ("×3"). */
  count: number;
  /** When it goes, unless someone is reading it. */
  expiresAt: number;
}

interface ToastState {
  toasts: ToastItem[];
  /** Timers stop while the pointer or a finger is on a toast, or the tab is hidden. */
  pausedAt: number | null;
  push: (message: string, variant: ToastVariant, action?: ToastAction) => void;
  dismiss: (id: string) => void;
  pause: () => void;
  resume: () => void;
}

interface Timing {
  ms: Record<ToastVariant, number>;
  /** A toast with a button stays long enough to reach it. */
  action: number;
}
/** The store: errors stay a little longer — they usually need reading, not just noticing. */
const STORE_TIMING: Timing = { ms: { success: 4000, info: 4000, warning: 6000, error: 6000 }, action: 8000 };
/** The admin: a success only confirms what the person just did, so it goes quickly; an error stays to be read. */
const ADMIN_TIMING: Timing = { ms: { success: 2600, info: 3500, warning: 5000, error: 7000 }, action: 6000 };
let timing = STORE_TIMING;
/** Never a wall of toasts: at most this many at once, the oldest going first. */
const MAX_VISIBLE = 3;

const lifetime = (variant: ToastVariant, action?: ToastAction) => (action ? Math.max(timing.ms[variant], timing.action) : timing.ms[variant]);
const quiet = (v: ToastVariant) => v === "success" || v === "info";

const useToastStore = create<ToastState>()((set, get) => ({
  toasts: [],
  pausedAt: null,
  push: (message, variant, action) => {
    const now = Date.now();
    set((state) => {
      // The same message again (a double tap, ten scans in a row) counts up on the toast already showing.
      const same = state.toasts.find((t) => t.message === message && t.variant === variant && !t.action && !action);
      if (same) return { toasts: state.toasts.map((t) => (t === same ? { ...t, count: t.count + 1, expiresAt: now + lifetime(variant) } : t)) };
      // A new confirmation replaces the last one ("Saved" then "Saved" is one line, not a stack). Errors and warnings
      // stay until read; a toast with an Undo stays so its button is still there to press.
      const keep = quiet(variant) ? state.toasts.filter((t) => !(quiet(t.variant) && !t.action)) : state.toasts;
      const item: ToastItem = { id: `${now}-${Math.random().toString(36).slice(2)}`, message, variant, action, count: 1, expiresAt: now + lifetime(variant, action) };
      return { toasts: [...keep, item].slice(-MAX_VISIBLE) };
    });
    schedule();
  },
  dismiss: (id) => {
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
    schedule();
  },
  pause: () => {
    if (get().pausedAt) return;
    set({ pausedAt: Date.now() });
    schedule();
  },
  resume: () => {
    const { pausedAt } = get();
    if (!pausedAt) return;
    const held = Date.now() - pausedAt;
    set((state) => ({ pausedAt: null, toasts: state.toasts.map((t) => ({ ...t, expiresAt: t.expiresAt + held })) }));
    schedule();
  },
}));

/** One timer for the whole stack: it wakes at the next expiry and clears what is due. */
let timer: ReturnType<typeof setTimeout> | null = null;
function schedule() {
  if (timer) clearTimeout(timer);
  timer = null;
  const { toasts, pausedAt } = useToastStore.getState();
  if (!toasts.length || pausedAt) return;
  const next = Math.min(...toasts.map((t) => t.expiresAt));
  timer = setTimeout(() => {
    const now = Date.now();
    useToastStore.setState((state) => (state.pausedAt ? state : { toasts: state.toasts.filter((t) => t.expiresAt > now) }));
    schedule();
  }, Math.max(0, next - Date.now()));
}

/** Imperative feedback for the action that was just taken. For persistent, contextual messages use
 * <Alert>; for system notifications use the admin notification bell. */
export const toast = {
  success: (message: string, options?: { action?: ToastAction }) => useToastStore.getState().push(message, "success", options?.action),
  error: (message: string) => useToastStore.getState().push(message, "error"),
  info: (message: string) => useToastStore.getState().push(message, "info"),
  warning: (message: string) => useToastStore.getState().push(message, "warning"),
};

const ICON: Record<ToastVariant, { icon: LucideIcon; className: string }> = {
  success: { icon: CheckCircle2, className: "text-success-600" },
  error: { icon: XCircle, className: "text-danger-600" },
  info: { icon: Info, className: "text-info-600" },
  warning: { icon: AlertTriangle, className: "text-warning-600" },
};

/** Admin toasts drop in from the top and leave the same way. */
const fromTop = {
  hidden: { opacity: 0, y: -12, scale: 0.97 },
  visible: variants.toast.visible,
  exit: { opacity: 0, y: -8, scale: 0.97, transition: variants.toast.exit.transition },
};

/** The admin toast's top edge: just below the top bar and any page bar stuck under it (lib/toast-position.ts). */
function measureToastTop(): number {
  const box = (el: Element | null) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom };
  };
  // Only bars pinned right now: the Orders filters scroll away on a phone (not sticky there) and must not count.
  const pinned = Array.from(document.querySelectorAll("[data-pinned-top]"))
    .filter((el) => ["sticky", "fixed"].includes(getComputedStyle(el).position))
    .map((el) => box(el)!);
  return toastTopEdge(box(document.querySelector("[data-admin-chrome]")), pinned, window.innerHeight);
}

/**
 * `placement="top"` (the admin): a compact pill at the top centre, dropped just below whatever is pinned at the top —
 * the top bar with its tabs, and a page's own sticky bar such as the Orders filters (owner, 2026-12-18: over the top bar
 * it hid the back, search and bell buttons; under it, the page's filters hid it). Every bottom bar (Save, Book courier,
 * Next call, bulk actions) and the thumb zone stay clear. Swipe it up or press ✕ to close it early; a finger or the
 * pointer on it holds it. The default keeps the store's bottom toasts as they were.
 */
export function Toaster({ placement = "bottom" }: { placement?: "bottom" | "top" }) {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  const pause = useToastStore((s) => s.pause);
  const resume = useToastStore((s) => s.resume);
  const top = placement === "top";
  // Measured when a toast shows, and again as the page scrolls or resizes (a filter bar sticks, the tabs collapse).
  const [topPx, setTopPx] = useState<number | null>(null);
  const showing = toasts.length > 0;
  useLayoutEffect(() => {
    if (!top || !showing) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setTopPx(measureToastTop()));
    };
    setTopPx(measureToastTop());
    window.addEventListener("resize", update);
    document.addEventListener("scroll", update, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", update);
      document.removeEventListener("scroll", update, true);
    };
  }, [top, showing]);

  useEffect(() => {
    if (!top) return;
    timing = ADMIN_TIMING;
    return () => {
      timing = STORE_TIMING;
    };
  }, [top]);

  // A hidden tab does not use up the time a toast has to be read.
  useEffect(() => {
    const onVisibility = () => (document.hidden ? pause() : resume());
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [pause, resume]);

  return (
    <div
      aria-live="polite"
      onPointerEnter={(e) => e.pointerType === "mouse" && pause()}
      onPointerLeave={(e) => e.pointerType === "mouse" && resume()}
      onPointerDown={(e) => e.pointerType !== "mouse" && pause()}
      onPointerUp={(e) => e.pointerType !== "mouse" && resume()}
      onPointerCancel={resume}
      style={top && topPx !== null ? { top: topPx } : undefined}
      className={cn(
        "pointer-events-none fixed z-toast flex flex-col gap-2",
        top
          ? // Before the first measurement: just under the top bar and its tabs (--density-chrome, globals.css).
            "inset-x-3 top-[calc(var(--density-chrome,3rem)+0.5rem)] items-center print:hidden"
          : "inset-x-4 bottom-[calc(var(--dock-offset)+1rem)] sm:inset-x-auto sm:right-4 sm:w-full sm:max-w-sm",
      )}
    >
      <AnimatePresence>
        {toasts.map((t) => {
          const { icon: Icon, className } = ICON[t.variant];
          return (
            <motion.div
              key={t.id}
              layout
              variants={top ? fromTop : variants.toast}
              initial="hidden"
              animate="visible"
              exit="exit"
              drag={top ? "y" : false}
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0.6, bottom: 0.05 }}
              onDragEnd={(_, info) => {
                if (info.offset.y < -24 || info.velocity.y < -300) dismiss(t.id);
              }}
              className={cn(
                "pointer-events-auto flex items-start gap-3",
                top
                  ? "w-fit min-w-[min(16rem,100%)] max-w-[min(30rem,100%)] rounded-2xl border border-line-subtle bg-surface px-3.5 py-2.5 shadow-float"
                  : "glass-panel rounded-xl px-4 py-3",
              )}
              role={t.variant === "error" ? "alert" : "status"}
            >
              <Icon size={18} className={cn("mt-0.5 shrink-0", className)} aria-hidden="true" />
              <p className={cn("flex-1 text-sm", top ? "text-fg" : "text-ink-800")}>
                <UiText>{t.message}</UiText>
                {t.count > 1 && (
                  <span className="ml-1.5 rounded-full bg-surface-muted px-1.5 text-xs font-medium tabular-nums text-fg-muted">
                    ×{t.count}
                  </span>
                )}
              </p>
              {t.action && (
                <button
                  type="button"
                  onClick={() => {
                    dismiss(t.id);
                    t.action!.onClick();
                  }}
                  className="-my-1 shrink-0 rounded-md px-2 py-1 text-sm font-semibold text-accent transition-colors duration-fast hover:bg-accent/10"
                >
                  {t.action.label}
                </button>
              )}
              <IconButton size="sm" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="-my-1 -mr-1.5">
                <X size={15} />
              </IconButton>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
