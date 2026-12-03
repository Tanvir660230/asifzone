/** The single tracking-consent gate for the storefront: every ad pixel (lib/pixels/) and the Clarity heatmap script ask
 * `hasAdTrackingConsent()` before anything loads or fires. The decision is the shopper's, made in the consent banner
 * (components/analytics/tracking-consent-banner.tsx) and kept in this browser. First-party, aggregate analytics to our
 * own API (PageViewTracker) and functional widgets (live chat) are not third-party tracking and are not gated here.
 *
 * What "no decision yet" means is the store's choice (Settings › Integrations › Tracking consent, TRACKING_CONSENT):
 *   - `ask` (the default): nothing is tracked or downloaded until the shopper taps Allow;
 *   - `notice`: trackers run from the first page, and Decline stops them in this browser for good.
 * An explicit Allow or Decline always wins.
 *
 * Bump the key's version to ask everyone again (e.g. when a new kind of tracker is added). */
import { publicRuntimeConfig } from "../runtime-config";

export type AdTrackingConsent = "granted" | "denied";
export type TrackingConsentMode = "ask" | "notice";

/** This store's rule for a shopper who hasn't chosen yet. Anything but `notice` is the safe `ask`. */
export function trackingConsentMode(): TrackingConsentMode {
  return publicRuntimeConfig().trackingConsent === "notice" ? "notice" : "ask";
}

const STORAGE_KEY = "az_tracking_consent_v1";
const CHANGE_EVENT = "az:tracking-consent";

export function getAdTrackingConsent(): AdTrackingConsent | null {
  try {
    if (typeof window === "undefined") return null;
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === "granted" || value === "denied" ? value : null;
  } catch {
    return null; // storage blocked (private mode, cookies off): treated as no decision
  }
}

export function hasAdTrackingConsent(): boolean {
  if (typeof window === "undefined") return false;
  const decision = getAdTrackingConsent();
  if (decision) return decision === "granted";
  return trackingConsentMode() === "notice";
}

export function setAdTrackingConsent(decision: AdTrackingConsent): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, decision);
  } catch {
    // can't persist — the choice still applies to this page view through the event below
  }
  syncAdConsentCookie();
  window.dispatchEvent(new CustomEvent<AdTrackingConsent>(CHANGE_EVENT, { detail: decision }));
}

/** Calls `listener` whenever the shopper makes or changes their choice in this tab. Returns the unsubscribe. */
export function onAdTrackingConsentChange(listener: (decision: AdTrackingConsent) => void): () => void {
  const handler = (e: Event) => listener((e as CustomEvent<AdTrackingConsent>).detail);
  window.addEventListener(CHANGE_EVENT, handler);
  return () => window.removeEventListener(CHANGE_EVENT, handler);
}

/** Asks the banner to open again (the footer's "Tracking preferences" link). */
export const OPEN_CONSENT_PREFERENCES_EVENT = "az:open-tracking-consent";

export function openTrackingPreferences(): void {
  window.dispatchEvent(new Event(OPEN_CONSENT_PREFERENCES_EVENT));
}

/** The effective choice, mirrored into a first-party cookie so the server knows it too: the decision lives in this
 * browser's storage, but an order's later server events (delivered purchase, apps/api lib/ad-signals/) are sent long
 * after the shopper left. `granted` / `denied` is what the pixels obey right now (an explicit choice, else the store's
 * rule), so the server never sends more than the browser would. One year, like the stored choice. */
const COOKIE = "az_ad_consent";
const COOKIE_MAX_AGE_S = 365 * 24 * 60 * 60;

export function syncAdConsentCookie(): void {
  try {
    if (typeof document === "undefined") return;
    const value = hasAdTrackingConsent() ? "granted" : "denied";
    if (document.cookie.split("; ").includes(`${COOKIE}=${value}`)) return;
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${COOKIE}=${value}; Max-Age=${COOKIE_MAX_AGE_S}; Path=/; SameSite=Lax${secure}`;
  } catch {
    // cookies blocked: the server falls back to "unknown" and sends nothing personal
  }
}
