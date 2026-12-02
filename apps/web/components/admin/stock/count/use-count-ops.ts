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
/** The server's figure for a line and when it last changed (its version). */
type ServerFigures = Figures & { version: number };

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

export function useCountOps(sessionId: string, lines: CountSessionLineView[] | undefined, { closed, onClosed }: { closed: boolean; onClosed: (lostTaps: number) => void }) {
  const [base, setBase] = useState<Map<string, ServerFigures>>(new Map());
  const [waitingForFinal, setWaitingForFinal] = useState(false);
  const [queue, setQueue] = useState<CountOp[]>([]);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const undoStack = useRef<CountOp[]>([]);
  const flushing = useRef(false);
  const queueRef = useRef<CountOp[]>([]);
  queueRef.current = queue;

  // Server figures merge line by line, the newer version winning: a reload that read the database before our last taps
  // landed can't take them off the screen. While taps are on their way the reload waits (they'd show twice).
  const mergeServer = useCallback((incoming: Array<ServerFigures & { variantId: string }>) => {
    setBase((b) => {
      const next = new Map(b);
      for (const l of incoming) {
        const have = next.get(l.variantId);
        if (!have || l.version >= have.version) next.set(l.variantId, { good: l.good, damaged: l.damaged, counted: l.counted, version: l.version });
      }
      return next;
    });
  }, []);
  useEffect(() => {
    if (!lines || flushing.current) return;
    mergeServer(lines);
  }, [lines, mergeServer]);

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
      mergeServer(r.lines);
      setError(null);
      setOnline(true);
      setWaitingForFinal(false);
    } catch (err) {
      const code = err instanceof ApiError ? (err.details as { code?: string; opId?: string } | undefined)?.code : undefined;
      if (code === "COUNT_SESSION_FINALIZING") {
        // The owner is making it final: keep the taps; they go in if the final stops and the count stays open.
        setWaitingForFinal(true);
      } else if (code === "COUNT_SESSION_CLOSED") {
        const lost = queueRef.current.length;
        setQueue([]);
        onClosed(lost);
      } else if (err instanceof ApiError && err.status === 400) {
        // A tap the server can't take (an item no longer tracked): drop that one, keep the rest.
        const bad = (err.details as { opId?: string } | undefined)?.opId ?? batch[0]!.id;
        setQueue((q) => q.filter((o) => o.id !== bad));
        setError(err.message);
      } else {
        setOnline(false);
      }
    } finally {
      flushing.current = false;
    }
  }, [closed, mergeServer, onClosed, sessionId]);

  useEffect(() => {
    if (!queue.length || closed) return;
    const t = setTimeout(() => void flush(), online && !waitingForFinal ? FLUSH_MS : 5000);
    return () => clearTimeout(t);
  }, [queue, online, flush, closed, waitingForFinal]);

  const figures = useMemo(() => {
    const out = new Map<string, Figures>(base);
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

  return { figures, push, undo, pending: queue.length, online, waitingForFinal, error, flush };
}
