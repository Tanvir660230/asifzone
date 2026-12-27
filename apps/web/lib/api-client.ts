import { apiBaseUrl } from "./runtime-config";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
/** The error text in a failed response's body. The API sends `{ error: "…" }`; a gateway or proxy in front of it may send
 * `{ error: { message } }` or anything else — never let an object reach the screen as "[object Object]". */
function bodyErrorText(data: unknown, fallback: string): string {
  const error = data && typeof data === "object" ? (data as { error?: unknown }).error : undefined;
  if (typeof error === "string" && error.trim()) return error;
  const nested = error && typeof error === "object" ? (error as { message?: unknown }).message : undefined;
  return typeof nested === "string" && nested.trim() ? nested : fallback;
}

export function getErrorMessage(err: unknown, fallback: string = "Something went wrong"): string {
  if (err instanceof ApiError || err instanceof Error) {
    return err.message || fallback;
  }
  if (err && typeof err === "object") {
    if (
      "type" in err ||
      "target" in err ||
      "srcElement" in err ||
      (err as { constructor?: { name?: string } }).constructor?.name?.includes("Event")
    ) {
      return fallback;
    }
    if ("message" in err && typeof (err as { message: unknown }).message === "string") {
      return (err as { message: string }).message;
    }
  }
  if (typeof err === "string" && err.trim().length > 0) {
    return err;
  }
  return fallback;
}


/** Like getErrorMessage, but for a 400 "Validation failed" it appends the server's per-field messages
 * ("Validation failed: Embroidery Type is required") — those are what tell an admin what to fix. */
export function describeApiError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    const details = err.details as { formErrors?: string[]; fieldErrors?: Record<string, string[] | undefined> } | undefined;
    const fieldMessages = details?.fieldErrors ? Object.values(details.fieldErrors).flat() : [];
    const messages = [...(details?.formErrors ?? []), ...fieldMessages].filter((m): m is string => Boolean(m));
    return messages.length ? `${err.message}: ${messages.slice(0, 3).join("; ")}` : err.message;
  }
  return fallback;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  isFormData?: boolean;
  /** Sent as the Idempotency-Key header (Phase 9 — see lib/idempotency.ts). */
  idempotencyKey?: string;
  /** React Query's signal: a superseded search (the next keystroke) aborts its request. */
  signal?: AbortSignal;
  /** The request may outlive the page (sent while the tab closes). */
  keepalive?: boolean;
}

/** The optional last argument of list/search API functions — pass React Query's `signal` through. */
export interface FetchSignal {
  signal?: AbortSignal;
}

/** Reads the (deliberately non-httpOnly) csrf_token cookie the API sets alongside the admin session, so
 * it can be echoed back as a header — a cross-site attacker can't read our cookies to do the same. */
function readCsrfCookie(): string | undefined {
  if (typeof document === "undefined") return undefined;
  const match = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]+)/);
  return match?.[1];
}

/** Whether this browser may hold a signed-in session at all. Every sign-in and every refresh (admin or customer) sets the
 * readable csrf_token cookie with the refresh token's lifetime, and sign-out clears it — so without it there is no
 * session to ask about, and a guest needn't pay a 401 + a failed refresh on every page. */
export function mayHaveSession(): boolean {
  return typeof document === "undefined" || readCsrfCookie() !== undefined;
}

// A 401 from any of these means "credentials were wrong" or "not logged in yet", never "session
// expired" — retrying them through a refresh would just waste a round trip on every failed login.
const SKIP_REFRESH_PATHS = [
  "/api/auth/refresh",
  "/api/auth/login",
  "/api/customers/refresh",
  "/api/customers/login",
  "/api/customers/register",
  "/api/customers/verify-otp",
  "/api/customers/google",
];

// Shared across every apiFetch call so several requests failing at once don't each fire their own
// refresh — the API rotates+invalidates the refresh token on each use, so concurrent refreshes would
// cause the second one to look like token reuse and log the session out for real.
let refreshPromise: Promise<boolean> | null = null;

/** The session a 401 from `path` should refresh, or null when there is none to refresh. Admin screens — including the
 * storefront previews framed under /admin — hold only the admin session: a shopper endpoint (/api/customers/…) answering
 * 401 there just means no shopper is signed in, and refreshing the ADMIN session for it would rotate the admin's tokens
 * and CSRF cookie in the middle of an edit (a request already carrying the old token then fails with 403). */
function refreshPathFor(path: string): string | null {
  const isAdminRealm = typeof window !== "undefined" && window.location.pathname.startsWith("/admin");
  if (!isAdminRealm) return "/api/customers/refresh";
  return path.startsWith("/api/customers/") ? null : "/api/auth/refresh";
}

function refreshSession(path: string): Promise<boolean> {
  const refreshPath = refreshPathFor(path);
  if (!refreshPath) return Promise.resolve(false);
  if (!refreshPromise) {
    refreshPromise = fetch(`${apiBaseUrl()}${refreshPath}`, { method: "POST", credentials: "include" })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

/** Runs client-side (credentials: "include" carries the httpOnly admin/customer cookies to the API).
 * A 401 triggers one silent refresh-and-retry before giving up — the access-token cookie is short-lived
 * (15 min) by design, and callers (useCurrentAdmin/useCurrentCustomer) should only redirect to login
 * once this has already failed. */
export async function apiFetch<T>(path: string, options: RequestOptions = {}, _retried = false): Promise<T> {
  const { method = "GET", body, isFormData = false, idempotencyKey, signal, keepalive } = options;
  const csrfToken = method === "GET" ? undefined : readCsrfCookie();

  const res = await fetch(`${apiBaseUrl()}${path}`, {
    method,
    signal,
    keepalive,
    credentials: "include",
    headers: {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: body === undefined ? undefined : isFormData ? (body as FormData) : JSON.stringify(body),
  });

  if (res.status === 401 && !_retried && !SKIP_REFRESH_PATHS.some((p) => path.startsWith(p))) {
    const refreshed = await refreshSession(path);
    if (refreshed) return apiFetch<T>(path, options, true);
  }

  if (res.status === 204) return undefined as T;

  const NOT_JSON = Symbol("not json");
  const parsed = await res.json().catch(() => NOT_JSON);
  const data = parsed === NOT_JSON ? {} : parsed;

  if (!res.ok) {
    throw new ApiError(res.status, bodyErrorText(data, "Something went wrong"), data.details);
  }
  // A success status with a body that isn't JSON — a captive portal's or proxy's HTML page, a response cut off on a weak
  // connection — is a failed request, not an empty result: resolving it to {} made callers crash on missing fields
  // (the product page's reviews threw "Cannot read properties of undefined (reading 'map')").
  if (parsed === NOT_JSON) {
    throw new ApiError(502, "The connection dropped — please try again.");
  }

  return data as T;
}

/** apiFetch's contract for a private file's bytes (an employee's photo, an ID card, a contract): GET with credentials
 * and one silent refresh on a 401. The caller shows it from an object URL — such a file has no address of its own. */
export async function apiBlob(path: string, _retried = false): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(`${apiBaseUrl()}${path}`, { credentials: "include" });
  } catch {
    throw new ApiError(0, "Network error — check the connection and retry");
  }
  if (res.status === 401 && !_retried && (await refreshSession(path))) return apiBlob(path, true);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, bodyErrorText(data, "The file couldn't be opened"), data.details);
  }
  return res.blob();
}

/** apiFetch's contract for a file download (CSV export): GET with credentials and one silent refresh on a 401, then the
 * browser saves the body. A failed request throws ApiError with the server's message instead of navigating to raw JSON. */
export async function apiDownload(path: string, fallbackName: string, _retried = false): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${apiBaseUrl()}${path}`, { credentials: "include" });
  } catch {
    throw new ApiError(0, "Network error — check the connection and retry");
  }
  if (res.status === 401 && !_retried && (await refreshSession(path))) return apiDownload(path, fallbackName, true);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, bodyErrorText(data, "Download failed"), data.details);
  }
  const name = /filename="?([^";]+)"?/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** apiFetch's contract (credentials, CSRF header, one silent session refresh on a 401, ApiError on failure) for a
 * multipart POST — over XHR, because fetch can't report upload progress. `onProgress` gets 0–1 as bytes go out. */
export function apiUploadWithProgress<T>(path: string, body: FormData, onProgress?: (fraction: number) => void, _retried = false): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${apiBaseUrl()}${path}`);
    xhr.withCredentials = true;
    const csrfToken = readCsrfCookie();
    if (csrfToken) xhr.setRequestHeader("X-CSRF-Token", csrfToken);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = async () => {
      if (xhr.status === 401 && !_retried && (await refreshSession(path))) {
        apiUploadWithProgress<T>(path, body, onProgress, true).then(resolve, reject);
        return;
      }
      let data: { error?: string; details?: unknown } = {};
      try {
        data = JSON.parse(xhr.responseText || "{}");
      } catch {
        // non-JSON error page (proxy timeout, too-large body rejected upstream) — fall through to the generic message
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else reject(new ApiError(xhr.status, bodyErrorText(data, xhr.status === 413 ? "File is too large" : "Upload failed"), data.details));
    };
    xhr.onerror = () => reject(new ApiError(0, "Network error — check the connection and retry"));
    xhr.onabort = () => reject(new ApiError(0, "Upload cancelled"));
    xhr.send(body);
  });
}
