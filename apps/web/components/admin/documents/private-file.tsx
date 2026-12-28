"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { privateFileBlob, privateFileKey } from "@/lib/api/finance";
import { cn } from "@/lib/utils";

/** A private file as something the page can show: its bytes are fetched with the admin's session and held as an object
 * URL for as long as the component is on screen. Such a file has no address of its own (human-use track F1). */
export function usePrivateFileUrl(id: string | null | undefined) {
  const q = useQuery({ queryKey: privateFileKey(id ?? ""), queryFn: () => privateFileBlob(id!), enabled: Boolean(id), staleTime: 5 * 60_000, gcTime: 5 * 60_000, retry: 1 });
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!q.data) return setUrl(null);
    const next = URL.createObjectURL(q.data);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [q.data]);
  return { url, loading: Boolean(id) && q.isLoading, failed: q.isError };
}

/** A private picture (an employee's photo, an ID card side). `alt` says what it is; a missing or unreadable one shows
 * `fallback` in the same box, so the layout never jumps. */
export function PrivateImage({ id, alt, className, fallback }: { id: string | null | undefined; alt: string; className?: string; fallback?: React.ReactNode }) {
  const { url, loading } = usePrivateFileUrl(id);
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element -- an object URL of a private file: next/image can't fetch it
    return <img src={url} alt={alt} className={cn("object-cover", className)} />;
  }
  return <span className={cn("flex items-center justify-center bg-surface-muted text-fg-subtle", loading && "animate-pulse", className)} aria-hidden={!loading} aria-busy={loading}>{loading ? null : fallback}</span>;
}

/** Opens a private file in a new tab (a PDF contract, a full-size ID card). The tab is opened at the click, then pointed
 * at the bytes once they arrive — a tab opened after the wait would be blocked as a pop-up. */
export async function openPrivateFile(id: string) {
  const tab = window.open("", "_blank");
  try {
    const url = URL.createObjectURL(await privateFileBlob(id));
    if (tab) tab.location.href = url;
    else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    tab?.close();
    throw e;
  }
}
