/**
 * The web app's Content-Security-Policy — one source of truth, applied per request by middleware.ts (which mints the
 * nonce). Next.js reads the nonce from the request's CSP header and puts it on its own scripts, so every page renders
 * dynamically (app/layout.tsx reads headers()).
 *
 * Scripts: a per-request nonce + 'strict-dynamic' and no host allowlist. Only scripts carrying the nonce (Next's own) run,
 * and scripts THEY create (the Meta/TikTok pixel loaders in lib/pixels/, Clarity, Tawk, Google sign-in) are trusted
 * through 'strict-dynamic'. An injected <script> or inline handler has no nonce and is blocked. No 'unsafe-inline' or
 * 'unsafe-eval' for scripts in production ('unsafe-eval' only under `next dev`, which needs it for fast refresh).
 *
 * The other directives list what the app actually loads (docs/MASTER_SYSTEM_INVENTORY.md SEC-03):
 *   - connect: our API, the pixel/heatmap/live-chat beacons, Google sign-in, IP Call BD's SIP WebSocket (admin calls);
 *   - frame: product videos (youtube-nocookie / Vimeo, the only embeds toVideoEmbed builds), Google sign-in, Tawk,
 *     same-origin (Product Builder preview), blob: (label PDF printing) and Facebook (Connect WhatsApp's sign-up);
 *   - img / media allow any https host: product descriptions, logos, banners and direct .mp4/.webm product videos are
 *     admin-authored and may point at any host. Images and media can't run script.
 *   - style keeps 'unsafe-inline': React style props, framer-motion and the Google/Tawk widgets set inline styles.
 *     A CSS injection can't execute script.
 *   - object 'none', base-uri 'self', form-action 'self' + the Meta pixel's /tr (gateways are reached by navigation),
 *     frame-ancestors 'self' (only our own Product Builder may frame a page).
 */
export interface CspOptions {
  nonce: string;
  /** The public API URL's origin (runtime configuration) — the same origin in production (nginx), :4000 locally. */
  apiOrigin: string;
  isDev: boolean;
  /** An admin page: its camera scanner reads barcodes with ZXing in WebAssembly (lib/scanner/detector.ts), so WebAssembly
   * may compile there ('wasm-unsafe-eval' — WebAssembly only, never JS eval). The storefront doesn't get it. */
  admin?: boolean;
}

/**
 * Meta's Conversions API Gateway for the pixel (set up in Events Manager, hosted for us by Datahash). Once a gateway is
 * attached to the pixel, Meta's fbevents.js also posts every event to the gateway host and its AWS fallback; without
 * these hosts the browser blocks those requests and the gateway never sees the events (Meta's own troubleshooting guide:
 * "add the gateway subdomain to the CSP"). Exact hosts, not wildcards: *.on.aws would allow any AWS-hosted app.
 * Seen 2026-11-08 (the Datahash pair) and 2026-11-10 (a second store pixel with its own gateway
 * pair); a store whose pixel has no gateway simply never calls them.
 */
const META_CAPI_GATEWAY = [
  "https://capig.datah04.com",
  "https://c3-8e86efd19c8c4086ae8a47d63bd9492e.ecs.us-east-1.on.aws",
  "https://demo-1.conversionsapigateway.com",
  "https://xd-f1cf3d4fdb19408ea770fc6f80817dcb.ecs.us-east-1.on.aws",
];
/** fbevents.js sends an event too large for a beacon as a hidden form posted to /tr (blocked as "form-action" on live). */
const META_PIXEL_FORM = "https://www.facebook.com/tr/";

/** The Google Ads tag (lib/pixels/google.ts): gtag.js and its conversion / remarketing beacons. gtag also pings the
 * shopper's country Google domain (google.com.bd) for remarketing lists, and runs one hidden frame on td.doubleclick.net. */
const GOOGLE_ADS_CONNECT = [
  "https://www.googletagmanager.com",
  "https://www.google.com",
  "https://www.google.com.bd",
  "https://www.googleadservices.com",
  "https://*.doubleclick.net",
];
const GOOGLE_ADS_FRAME = ["https://td.doubleclick.net", "https://www.googletagmanager.com"];

const TRACKING_CONNECT = [
  "https://www.facebook.com",
  "https://connect.facebook.net",
  "https://*.tiktok.com",
  "https://*.tiktokw.us",
  ...GOOGLE_ADS_CONNECT,
  "https://*.clarity.ms",
  ...META_CAPI_GATEWAY,
];
const LIVE_CHAT = ["https://*.tawk.to", "wss://*.tawk.to"];
const GOOGLE_SIGN_IN = "https://accounts.google.com";
const VIDEO_EMBEDS = ["https://www.youtube-nocookie.com", "https://player.vimeo.com"];
/** Settings › Integrations › Connect WhatsApp: the Facebook SDK's helper frames and API calls for Meta's sign-up. */
const META_SIGNUP = ["https://www.facebook.com", "https://web.facebook.com", "https://staticxx.facebook.com", "https://graph.facebook.com"];
/** The admin's browser softphone (components/admin/softphone): SIP over WebSocket to IP Call BD (talk.ipcall.bd by default).
 * The API only hands out an ipcall.bd server, so these are the only hosts it can ever use. */
const IPCALL_SIP = ["wss://ipcall.bd", "wss://*.ipcall.bd"];

export function buildContentSecurityPolicy({ nonce, apiOrigin, isDev, admin = false }: CspOptions): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(admin ? ["'wasm-unsafe-eval'"] : []), ...(isDev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'", GOOGLE_SIGN_IN],
    "img-src": ["'self'", "data:", "blob:", "https:", apiOrigin],
    "font-src": ["'self'", "data:", "https://*.tawk.to"],
    "connect-src": ["'self'", apiOrigin, ...TRACKING_CONNECT, ...LIVE_CHAT, GOOGLE_SIGN_IN, ...META_SIGNUP, ...IPCALL_SIP, ...(isDev ? ["ws:"] : [])],
    "frame-src": ["'self'", "blob:", ...VIDEO_EMBEDS, GOOGLE_SIGN_IN, "https://*.tawk.to", ...META_SIGNUP, ...GOOGLE_ADS_FRAME],
    "media-src": ["'self'", "blob:", "https:", apiOrigin],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'", META_PIXEL_FORM],
    "frame-ancestors": ["'self'"],
  };
  // No upgrade-insecure-requests: production is https-only already (nginx redirect + HSTS), and it would break a local
  // `next start` against the http://localhost API.
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${[...new Set(sources)].join(" ")}`)
    .join("; ");
}

/** 128 random bits, base64 — a fresh one per request. Edge-runtime safe (Web Crypto only). */
export function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}
