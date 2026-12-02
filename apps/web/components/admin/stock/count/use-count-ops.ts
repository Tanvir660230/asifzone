"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CountSessionLineView } from "@clothing-brand/shared";
import { ApiError } from "@/lib/api-client";
import { sendCountOps } from "@/lib/api/stock-count";

/**
 * The counting phone's side of a count session: every tap is shown at once and queued (kept in this browser, so a lost
 * network or a closed tab loses nothing), then sent in order; each tap carries its own id, so a resend is never counted
 * twice. The server answers with the shared figure for the items touched (others' taps included).
 */

export type CountField = "good" | "damaged";
export interface CountOp {
  id: string;
  variantId: string;
  field: CountField;
  delta?: number;
  setTo?: number;
}
type Figures = { good: number; damaged: number; counted: boolean };

const FLUSH_MS = 700;
const storeKey = (sessionId: string) => `stock-count-queue:${sessionId}`;
const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

function readQueue(sessionId: string): CountOp[] {
  try {
    const raw = localStorage.getItem(storeKey(sessionId));
    return raw ? (JSON.parse(raw) as CountOp[]) : [];
  } catch {
    return [];
  }
}

function apply(base: Figures, op: CountOp): Figures {
  const current = base[op.field];
  const next = op.setTo !== undefined ? op.setTo : Math.max(0, current + (op.delta ?? 0));
  return { ...base, [op.field]: next, counted: true };
}

export function useCountOps(sessionId: string, lines: CountSessionLineView[] | undefined, { closed, onClosed }: { closed: boolean; onClosed: () => void }) {
  const [base, setBase] = useState<Map<string, Figures>>(new Map());
  const [queue, setQueue] = useState<CountOp[]>([]);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const undoStack = useRef<CountOp[]>([]);
  const flushing = useRef(false);
  const queueRef = useRef<CountOp[]>([]);
  queueRef.current = queue;

  // The server's figures whenever the session is (re)loaded.
  useEffect(() => {
    if (!lines) return;
    setBase(new Map(lines.map((l) => [l.variantId, { good: l.good, damaged: l.damaged, counted: l.counted }])));
  }, [lines]);

  // A queue left by a closed tab or a dead battery comes back.
  useEffect(() => {
    setQueue(readQueue(sessionId));
    setOnline(typeof navigator === "undefined" ? true : navigator.onLine);
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, [sessionId]);

  useEffect(() => {
    try {
      if (queue.length) localStorage.setItem(storeKey(sessionId), JSON.stringify(queue));
      else localStorage.removeItem(storeKey(sessionId));
    } catch {
      /* private mode: the queue lives in memory only */
    }
  }, [queue, sessionId]);

  const flush = useCallback(async () => {
    if (flushing.current || closed) return;
    const batch = queueRef.current.slice(0, 200);
    if (!batch.length) return;
    flushing.current = true;
    try {
      const r = await sendCountOps(sessionId, { ops: batch });
      const sent = new Set(batch.map((o) => o.id));
      setQueue((q) => q.filter((o) => !sent.has(o.id)));
      setBase((b) => {
        const next = new Map(b);
        for (const l of r.lines) next.set(l.variantId, { good: l.good, damaged: l.damaged, counted: l.counted });
        return next;
      });
      setError(null);
      setOnline(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // Made final (or cancelled) by someone else: these taps can't go in any more.
        setQueue([]);
        onClosed();
      } else if (err instanceof ApiError && err.status === 400) {
        // A tap the server can't take (an item no longer tracked): drop it, keep the rest.
        const bad = batch[0]!;
        setQueue((q) => q.filter((o) => o.id !== bad.id));
        setError(err.message);
      } else {
        setOnline(false);
      }
    } finally {
      flushing.current = false;
    }
  }, [closed, onClosed, sessionId]);

  useEffect(() => {
    if (!queue.length || closed) return;
    const t = setTimeout(() => void flush(), online ? FLUSH_MS : 5000);
    return () => clearTimeout(t);
  }, [queue, online, flush, closed]);

  const figures = useMemo(() => {
    const out = new Map(base);
    for (const op of queue) out.set(op.variantId, apply(out.get(op.variantId) ?? { good: 0, damaged: 0, counted: false }, op));
    return out;
  }, [base, queue]);

  const push = useCallback(
    (variantId: string, field: CountField, change: { delta?: number; setTo?: number }, { undoable = true } = {}) => {
      if (closed) return;
      const before = figures.get(variantId) ?? { good: 0, damaged: 0, counted: false };
      const op: CountOp = { id: newId(), variantId, field, ...change };
      if (undoable) {
        // Undo is the opposite tap (a typed number undoes to the figure before it).
        undoStack.current.push(change.setTo !== undefined ? { id: "", variantId, field, setTo: before[field] } : { id: "", variantId, field, delta: -(change.delta ?? 0) });
        if (undoStack.current.length > 50) undoStack.current.shift();
      }
      setQueue((q) => [...q, op]);
      if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(8);
    },
    [closed, figures],
  );

  const undo = useCallback(() => {
    const inverse = undoStack.current.pop();
    if (!inverse) return null;
    push(inverse.variantId, inverse.field, inverse.setTo !== undefined ? { setTo: inverse.setTo } : { delta: inverse.delta }, { undoable: false });
    return inverse.variantId;
  }, [push]);

  return { figures, push, undo, canUndo: undoStack.current.length > 0, pending: queue.length, online, error, flush };
}
