"use client";

import { useEffect } from "react";
import { dehydrate, hydrate, type DehydratedState, type QueryClient } from "@tanstack/react-query";

/**
 * Instant reopen for the console (2026-12-03): what an admin last saw is kept in this browser's IndexedDB, so opening
 * the console — or a page visited before — paints that at once while the fresh answer loads behind it, instead of a
 * skeleton for every query. Fresh data always replaces it (hydrate never overwrites a newer answer, and the kept
 * answers are older than staleTime, so every one is refetched on mount).
 *
 * Kept per admin; anything belonging to another admin is deleted on open, everything on sign-out, nothing older than a
 * day is used, and a new deploy (BUILD) throws it all away so a page never meets an answer shaped by older code.
 *
 * Restoring happens in an effect, after the console's first render — so the page must hydrate in that same first pass.
 * Never put a loading.tsx (a Suspense boundary) around admin pages: the page then hydrates a moment later, after this
 * restore has filled the cache, and draws something the server didn't send (React #418 on phones, ERP v2 2026-12-16;
 * guarded in tests/architecture/navigation.test.ts).
 */
const DB = "az-console";
const STORE = "cache";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_BYTES = 4 * 1024 * 1024;
const SAVE_EVERY_MS = 2000;
const BUILD = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";

interface Saved {
  build: string;
  savedAt: number;
  state: DehydratedState;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

/** Sign-out: nothing of this admin's stays in the browser. */
export async function clearConsoleCache(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  await run("readwrite", (s) => s.clear()).catch(() => undefined);
}

/**
 * Read-only views only. An edit form fills its fields once from the first answer it gets, so a kept (older) answer would
 * put yesterday's values into a form after a reload — the product wizard's e2e caught exactly that. So nothing is kept
 * unless it is a list, a dashboard or a report that simply re-renders when the fresh answer arrives.
 */
const KEEP_ROOTS = ["admin-orders", "admin-order-stats", "checkout-leads", "notifications", "dashboard-recent-orders"];
const KEEP_PREFIX = ["analytics-"];
const KEEP_PAIRS: Record<string, string[]> = {
  "stock-hub": ["overview", "health", "expected", "purchases"],
  finance: ["center", "owner-home", "profit", "statements", "business", "spending", "cash-forecast"],
};

export function keepQuery(key: readonly unknown[]): boolean {
  const [root, second] = key;
  if (typeof root !== "string") return false;
  if (KEEP_ROOTS.includes(root) || KEEP_PREFIX.some((p) => root.startsWith(p))) return true;
  return typeof second === "string" && (KEEP_PAIRS[root]?.includes(second) ?? false);
}

/** Only finished, successful answers of the read-only views above. */
function keep(query: { queryKey: readonly unknown[]; state: { status: string } }): boolean {
  return query.state.status === "success" && keepQuery(query.queryKey);
}

/** Drops the largest answers until the whole snapshot fits — a long order list must not push out everything else. */
export function trimToFit(state: DehydratedState, maxBytes = MAX_BYTES): DehydratedState {
  const sized = state.queries.map((q) => ({ q, bytes: JSON.stringify(q).length }));
  let total = sized.reduce((s, x) => s + x.bytes, 0);
  if (total <= maxBytes) return state;
  sized.sort((a, b) => b.bytes - a.bytes);
  const dropped = new Set<unknown>();
  for (const x of sized) {
    if (total <= maxBytes) break;
    dropped.add(x.q);
    total -= x.bytes;
  }
  return { ...state, queries: state.queries.filter((q) => !dropped.has(q)) };
}

export function usable(saved: Saved | undefined, now = Date.now()): saved is Saved {
  return !!saved && saved.build === BUILD && now - saved.savedAt < MAX_AGE_MS;
}

/** Restores this admin's last answers, then keeps saving them (a couple of seconds after things settle). */
export function useConsoleCache(queryClient: QueryClient, adminId: string | undefined): void {
  useEffect(() => {
    if (!adminId || typeof indexedDB === "undefined") return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    void (async () => {
      try {
        const keys = (await run("readonly", (s) => s.getAllKeys())) as string[];
        await Promise.all(keys.filter((k) => k !== adminId).map((k) => run("readwrite", (s) => s.delete(k))));
        const saved = (await run("readonly", (s) => s.get(adminId))) as Saved | undefined;
        if (!stopped && usable(saved)) hydrate(queryClient, saved.state);
      } catch {
        // Private mode, storage full or blocked — the console simply loads as before.
      }
    })();

    const save = () => {
      timer = undefined;
      const state = trimToFit(dehydrate(queryClient, { shouldDehydrateQuery: keep }));
      const value: Saved = { build: BUILD, savedAt: Date.now(), state };
      void run("readwrite", (s) => s.put(value, adminId)).catch(() => undefined);
    };
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "success" || timer) return;
      timer = setTimeout(save, SAVE_EVERY_MS);
    });
    return () => {
      stopped = true;
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [queryClient, adminId]);
}
