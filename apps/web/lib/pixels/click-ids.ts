/** Google Ads click ids from the landing URL (`?gclid=`, `?gbraid=`, `?wbraid=`), kept 90 days in first-party cookies
 * (`az_gclid`, `az_gbraid`, `az_wbraid`) so the API can attach them to the order and later report the delivered
 * purchase to Google (apps/api lib/ad-signals/). 90 days is Google's click-to-conversion window. Called only after the
 * shopper allowed ad tracking (lib/pixels/index.ts), and whether or not the browser Google tag is installed — the
 * server-side conversion works without it. */

const PARAMS = ["gclid", "gbraid", "wbraid"] as const;
const CLICK_ID = /^[\w-]{10,200}$/;
const MAX_AGE_S = 90 * 24 * 60 * 60;

export function rememberGoogleClickIds(search: string = window.location.search): void {
  try {
    const query = new URLSearchParams(search);
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    for (const param of PARAMS) {
      const id = query.get(param);
      if (id && CLICK_ID.test(id)) document.cookie = `az_${param}=${id}; Max-Age=${MAX_AGE_S}; Path=/; SameSite=Lax${secure}`;
    }
  } catch {
    // tracking is best-effort
  }
}

/** A shopper who declines ad tracking (or withdraws it) leaves no Google click id behind for the server to send. */
export function forgetGoogleClickIds(): void {
  try {
    for (const param of PARAMS) if (document.cookie.includes(`az_${param}=`)) document.cookie = `az_${param}=; Max-Age=0; Path=/; SameSite=Lax`;
  } catch {
    // tracking is best-effort
  }
}
