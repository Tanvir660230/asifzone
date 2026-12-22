import { z } from "zod";
import type { PublicRuntimeConfig } from "./runtime-config";

/**
 * Dashboard-managed integrations — the third-party credentials and ids an OWNER sets from Settings › Integrations instead
 * of the server's environment. Every installation keeps its own values in its own
 * database; a value saved here wins over the environment variable of the same name, and clearing it falls back to that
 * variable again. Keys ARE the environment variable names, so the provider registry and docs keep one vocabulary.
 *
 * Infrastructure stays in the environment on purpose (database, Redis, JWT secrets, origins, INSTALL_ID, theme): a store
 * must be able to boot and reach its own database before it can read anything from it.
 */

export type IntegrationFieldKind = "text" | "secret" | "select";

export interface IntegrationField {
  key: string;
  label: string;
  kind: IntegrationFieldKind;
  /** Short help under the field. */
  help?: string;
  placeholder?: string;
  options?: ReadonlyArray<{ value: string; label: string }>;
  /** A credential the integration cannot work without. */
  required?: boolean;
  /** Edited on a settings page of its own, so the integration's card leaves it out. */
  ownPage?: boolean;
}

export type IntegrationGroup = "payments" | "courier" | "messaging" | "calls" | "inbox" | "marketing" | "signin" | "ai";

export interface IntegrationDefinition {
  id: string;
  name: string;
  group: IntegrationGroup;
  description: string;
  /** Where the owner gets these values. */
  docsHint: string;
  fields: readonly IntegrationField[];
}

export const INTEGRATION_GROUP_LABELS: Readonly<Record<IntegrationGroup, string>> = {
  payments: "Online payments",
  courier: "Courier",
  messaging: "SMS, email & push",
  calls: "Phone calls",
  inbox: "Customer messages",
  marketing: "Ads & analytics",
  signin: "Customer sign-in",
  ai: "AI assistant",
};

const SANDBOX_LIVE_SSL = [
  { value: "false", label: "Sandbox (test payments)" },
  { value: "true", label: "Live (real payments)" },
] as const;
const SANDBOX_LIVE_EPS = [
  { value: "true", label: "Sandbox (test payments)" },
  { value: "false", label: "Live (real payments)" },
] as const;

const COURIER_MODES = [
  { value: "false", label: "Sandbox (test parcels)" },
  { value: "true", label: "Live (real parcels)" },
] as const;

const TRACKING_CONSENT_OPTIONS = [
  { value: "ask", label: "Ask first (only after Allow)" },
  { value: "notice", label: "Unless the shopper declines" },
] as const;

export const INTEGRATIONS: readonly IntegrationDefinition[] = [
  {
    id: "sslcommerz",
    name: "SSLCommerz",
    group: "payments",
    description: "Cards, bKash, Nagad and bank payments at checkout.",
    docsHint: "SSLCommerz merchant panel › API credentials",
    fields: [
      { key: "SSLCOMMERZ_STORE_ID", label: "Store ID", kind: "text", required: true },
      { key: "SSLCOMMERZ_STORE_PASSWORD", label: "Store password", kind: "secret", required: true },
      { key: "SSLCOMMERZ_IS_LIVE", label: "Mode", kind: "select", options: SANDBOX_LIVE_SSL, help: "Use Sandbox until test payments work end to end." },
    ],
  },
  {
    id: "eps",
    name: "EPS",
    group: "payments",
    description: "EPS payment gateway at checkout.",
    docsHint: "Issued by EPS support (info@eps.com.bd)",
    fields: [
      { key: "EPS_MERCHANT_ID", label: "Merchant ID", kind: "text", required: true },
      { key: "EPS_STORE_ID", label: "Store ID", kind: "text", required: true },
      { key: "EPS_USERNAME", label: "Username", kind: "text", required: true },
      { key: "EPS_PASSWORD", label: "Password", kind: "secret", required: true },
      { key: "EPS_HASH_KEY", label: "Hash key", kind: "secret", required: true },
      { key: "EPS_SANDBOX", label: "Mode", kind: "select", options: SANDBOX_LIVE_EPS, help: "Use Sandbox until test payments work end to end." },
    ],
  },
  {
    id: "steadfast",
    name: "Steadfast",
    group: "courier",
    description: "Book parcels, track delivery status and check a customer's delivery record.",
    docsHint: "Steadfast merchant panel › API",
    fields: [
      { key: "STEADFAST_API_KEY", label: "API key", kind: "secret", required: true },
      { key: "STEADFAST_SECRET_KEY", label: "Secret key", kind: "secret", required: true },
      {
        key: "STEADFAST_WEBHOOK_TOKEN",
        label: "Status webhook token",
        kind: "secret",
        help: "A password of your own for the delivery-status webhook. Generate one, then paste the webhook URL into Steadfast › Notify URL.",
      },
      {
        key: "STEADFAST_AUTO_PICKUP",
        label: "Daily automatic pickup",
        kind: "select",
        options: [
          { value: "off", label: "Off" },
          { value: "on", label: "On" },
        ],
        help: "Asks Steadfast for a rider once a day for the parcels that are booked and waiting. It books nothing itself. Set the pickup place on the Courier desk first.",
      },
      { key: "STEADFAST_AUTO_PICKUP_TIME", label: "Pickup request time", kind: "text", help: "Store time, like 16:00 or 4 pm. Blank = 4 pm." },
      { key: "STEADFAST_AUTO_PICKUP_DAYS", label: "Pickup days", kind: "text", help: "Like: Sat Sun Mon Tue Wed Thu. Blank = every day." },
      { key: "STEADFAST_AUTO_PICKUP_MIN", label: "Fewest parcels to ask for", kind: "text", help: "No request goes when fewer parcels are waiting. Blank = 1." },
      { key: "STEADFAST_AUTO_PICKUP_NOTE", label: "Note for the rider", kind: "text" },
    ],
  },
  {
    id: "fraudchecker",
    name: "Other couriers' record",
    group: "courier",
    description: "Adds a buyer's parcels with Pathao, Paperfly and CarryBee to the Courier record, beside Steadfast's own. Steadfast's figures still come from Steadfast.",
    docsHint: "fraudchecker.link panel › API & Integrations",
    fields: [
      {
        key: "FRAUDCHECKER_API_KEY",
        label: "API key",
        kind: "secret",
        required: true,
        help: "A phone is looked up once and kept for 3 days, so the plan's daily searches last. When the service gives no answer the record simply shows Steadfast alone.",
      },
    ],
  },
  {
    id: "pathao",
    name: "Pathao",
    group: "courier",
    description: "A second courier: book an order with Pathao from its delivery card and keep its status in step. Steadfast stays the main courier.",
    docsHint: "Pathao merchant panel › Developers API (client ID and secret); your merchant login; Stores › store ID",
    fields: [
      { key: "PATHAO_CLIENT_ID", label: "Client ID", kind: "text", required: true },
      { key: "PATHAO_CLIENT_SECRET", label: "Client secret", kind: "secret", required: true },
      { key: "PATHAO_USERNAME", label: "Merchant email", kind: "text", required: true },
      { key: "PATHAO_PASSWORD", label: "Merchant password", kind: "secret", required: true },
      { key: "PATHAO_STORE_ID", label: "Store ID", kind: "text", required: true, help: "The pickup store parcels leave from (Pathao panel › Stores)." },
      { key: "PATHAO_LIVE", label: "Mode", kind: "select", options: COURIER_MODES, help: "Book one test parcel in Sandbox first; switch to Live once it books and its status syncs." },
    ],
  },
  {
    id: "redx",
    name: "RedX",
    group: "courier",
    description: "A second courier: book an order with RedX from its delivery card and keep its status in step. Steadfast stays the main courier.",
    docsHint: "RedX merchant panel › Developer API › access token",
    fields: [
      { key: "REDX_API_TOKEN", label: "API access token", kind: "secret", required: true },
      { key: "REDX_PICKUP_STORE_ID", label: "Pickup store ID", kind: "text", help: "Optional: the pickup store parcels leave from." },
      { key: "REDX_LIVE", label: "Mode", kind: "select", options: COURIER_MODES, help: "Book one test parcel in Sandbox first; switch to Live once it books and its status syncs." },
    ],
  },
  {
    id: "bulksmsbd",
    name: "BulkSMSBD",
    group: "messaging",
    description: "Order SMS to customers and alerts to staff.",
    docsHint: "BulkSMSBD dashboard › API",
    fields: [
      { key: "BULKSMSBD_API_KEY", label: "API key", kind: "secret", required: true },
      { key: "BULKSMSBD_SENDER_ID", label: "Sender ID", kind: "text", required: true, help: "The approved sender name or number, not the API key." },
    ],
  },
  {
    id: "resend",
    name: "Resend",
    group: "messaging",
    description: "Order and account emails.",
    docsHint: "resend.com › API Keys (verify your domain first)",
    fields: [
      { key: "RESEND_API_KEY", label: "API key", kind: "secret", required: true },
      { key: "RESEND_FROM_ADDRESS", label: "From address", kind: "text", placeholder: "Store Name <orders@yourdomain.com>" },
    ],
  },
  {
    id: "webpush",
    name: "Web push",
    group: "messaging",
    description: "Browser notifications for customers who opt in.",
    docsHint: "Generate a key pair here — no outside account needed",
    fields: [
      { key: "WEB_PUSH_PUBLIC_KEY", label: "Public key", kind: "text", required: true },
      { key: "WEB_PUSH_PRIVATE_KEY", label: "Private key", kind: "secret", required: true },
      { key: "WEB_PUSH_CONTACT_EMAIL", label: "Contact email", kind: "text", placeholder: "support@yourdomain.com" },
    ],
  },
  {
    id: "ipcallbd",
    name: "IP Call BD",
    group: "calls",
    description: "Call customers from the admin, in the browser, through your IP Call BD line. Staff can still use their own phone instead.",
    docsHint: "IP Call BD account › Extensions (or support@ipcall.bd). The line must be allowed to call mobile numbers.",
    fields: [
      { key: "IPCALL_SERVER", label: "Server", kind: "text", placeholder: "talk.ipcall.bd", help: "Leave blank for talk.ipcall.bd." },
      { key: "IPCALL_EXTENSION", label: "Extension", kind: "text", required: true, placeholder: "55500" },
      { key: "IPCALL_PASSWORD", label: "Extension password", kind: "secret", required: true },
      {
        key: "IPCALL_UNANSWERED_SMS",
        label: "SMS after an unanswered call",
        kind: "select",
        options: [
          { value: "off", label: "Off — staff send it from the call card" },
          { value: "on", label: "On — send it automatically, once a day per order" },
        ],
        help: "A short Bangla SMS (\"we called to confirm your order\"), with the self-confirm link when that is on. Uses the store's SMS credits.",
      },
      {
        key: "IPCALL_SERVER_WATCH",
        label: "Ring phones when the admin is closed",
        kind: "select",
        options: [
          { value: "on", label: "On — the server listens on the line, logs every ring and notifies staff phones" },
          { value: "off", label: "Off — only open admin pages hear the line" },
        ],
        help: "Blank means on. Turn it off if IP Call BD forwards unanswered calls to a mobile number: the server counts as one more phone on the line.",
      },
      {
        key: "IPCALL_WATCH_EXTENSION",
        label: "Call-log extension",
        kind: "text",
        placeholder: "84908",
        help: "A spare extension that rings with the store number and is used by nobody else. The server stays on it day and night and records every call, missed ones too. Leave blank to listen on the store line.",
      },
      { key: "IPCALL_WATCH_PASSWORD", label: "Call-log extension password", kind: "secret" },
      {
        key: "IPCALL_API_KEY",
        label: "API key (call history)",
        kind: "secret",
        help: "IP Call BD portal › Developers › Your API Key. With it every call on the line shows in Calls within a minute — also those made or taken in the IP Call app or on a desk phone — with its recording.",
      },
      {
        key: "IPCALL_AGENT_NAMES",
        label: "Extension names",
        kind: "text",
        placeholder: "33353=Tanvir, 33354=Taslim",
        help: "Who uses which extension, for calls made outside the admin. Staff with their own line on the Team page are named already.",
      },
      {
        key: "IPCALL_MISSED_SMS",
        label: "SMS after a missed call",
        kind: "select",
        options: [
          { value: "off", label: "Off" },
          { value: "on", label: "On — tell the caller we'll call back, once in 12 hours per number" },
        ],
        help: "A short Bangla SMS to a customer whose call nobody answered. Uses the store's SMS credits.",
      },
      {
        key: "IPCALL_CONFIRM_CALL",
        label: "Automatic confirmation call",
        kind: "select",
        options: [
          { value: "off", label: "Off" },
          { value: "on", label: "On — call new website cash-on-delivery orders" },
        ],
        help: "IP Call BD rings the customer and plays the recorded message: press 1 confirms the order, press 2 puts it in Call now for staff. Only between 9 am and 9:30 pm; staff-entered orders are never called. Each call is charged on the IP number.",
      },
      {
        key: "IPCALL_CONFIRM_VOICE",
        label: "Confirmation call voice",
        kind: "text",
        placeholder: "v14_046b60633",
        help: "The voice file's campaign name — IP Call BD portal › Manage Voice File.",
      },
      {
        key: "IPCALL_CONFIRM_DAILY_LIMIT",
        label: "Automatic calls a day",
        kind: "text",
        placeholder: "20",
        help: "At most this many automatic calls a day. Blank means 20.",
      },
      {
        key: "IPCALL_CONFIRM_DELAY",
        label: "Call after (minutes)",
        kind: "text",
        placeholder: "10",
        help: "How long after the order is placed. Blank means 10 minutes.",
      },
      {
        key: "IPCALL_CONFIRM_RETRY",
        label: "Second automatic call",
        kind: "select",
        options: [
          { value: "off", label: "Off" },
          { value: "on", label: "On — call once more after 2 hours with no reply" },
        ],
        help: "For a customer who didn't pick up or pressed nothing, while staff haven't touched the order. Counts towards the day's calls.",
      },
      {
        key: "IPCALL_NUMBER",
        label: "IP number",
        kind: "text",
        placeholder: "09639333274",
        help: "With its password below, the money left on the number shows on the Calls page and the bell warns when it runs low.",
      },
      { key: "IPCALL_NUMBER_PASSWORD", label: "IP number password", kind: "secret", help: "IP Call BD portal › Manage IP Number › Password." },
      {
        key: "IPCALL_LOW_BALANCE",
        label: "Warn when balance is under",
        kind: "text",
        placeholder: "50",
        help: "An amount in the line's currency. Blank means 50.",
      },
    ],
  },
  {
    id: "meta",
    name: "Meta (Facebook) Pixel",
    group: "marketing",
    description: "Pixel in the browser plus server-side purchase events (Conversions API).",
    docsHint: "Meta Events Manager › Data sources › your pixel › Settings",
    fields: [
      { key: "META_PIXEL_ID", label: "Pixel ID", kind: "text", required: true },
      { key: "META_ACCESS_TOKEN", label: "Conversions API access token", kind: "secret", help: "Optional. Adds server-side purchase events." },
      { key: "META_TEST_EVENT_CODE", label: "Test event code", kind: "text", help: "Only while testing in Events Manager › Test events. Leave blank otherwise." },
      {
        key: "AD_PURCHASE_TIMING",
        label: "Count an order as a purchase",
        kind: "select",
        ownPage: true,
        options: [
          { value: "confirmed", label: "When it is confirmed" },
          { value: "placed", label: "As soon as it is placed" },
        ],
        help: "When a website order is reported to Meta and TikTok as a purchase. Confirmed: fewer, real orders, and late confirms reach the ads late. Placed: every order at once, cancelled ones included. Applies to new orders from the moment you save.",
      },
    ],
  },
  {
    id: "meta_ads",
    name: "Meta ad spend (for the books)",
    group: "marketing",
    description: "Brings each campaign's daily spend into Finance, so profit after ads is exact. Read-only.",
    docsHint: "Meta Business Settings › Users › System users › Generate token (ads_read). Ad account id: Ads Manager, top left (act_…)",
    fields: [
      { key: "META_ADS_ACCESS_TOKEN", label: "Access token (ads_read)", kind: "secret", required: true },
      { key: "META_ADS_ACCOUNT_IDS", label: "Ad account ids", kind: "text", required: true, placeholder: "act_1234567890", help: "One or more, separated by commas. Add each as an Ad platform account in Finance › Money accounts with this id as its reference." },
      { key: "META_ADS_TAX_PERCENT", label: "VAT on spend (%)", kind: "text", placeholder: "5", help: "What Meta adds to the spend on your bill (Bangladesh: 5). Ads Manager shows spend without it; the books take spend + this." },
    ],
  },
  {
    id: "tiktok_ads",
    name: "TikTok ad spend (for the books)",
    group: "marketing",
    description: "Brings each TikTok campaign's daily spend into Finance, next to Meta's. Read-only.",
    docsHint: "TikTok for Business Developers › My apps › your app (scope: Reporting) › Advertiser authorization → long-term access token. Advertiser id: Ads Manager, top left",
    fields: [
      { key: "TIKTOK_ADS_ACCESS_TOKEN", label: "Access token (reporting)", kind: "secret", required: true },
      { key: "TIKTOK_ADS_ADVERTISER_IDS", label: "Advertiser ids", kind: "text", required: true, placeholder: "7711798919910572053", help: "One or more, separated by commas. Add each as an Ad platform account in Finance › Money accounts with this id as its reference." },
      { key: "TIKTOK_ADS_TAX_PERCENT", label: "Tax on spend (%)", kind: "text", placeholder: "5", help: "The sales tax TikTok adds to each top-up (Bangladesh: 5). The books take spend + this." },
    ],
  },
  {
    id: "tiktok",
    name: "TikTok Pixel",
    group: "marketing",
    description: "Pixel in the browser plus server-side purchase events (Events API).",
    docsHint: "TikTok Ads Manager › Tools › Events › Web events › your pixel › Settings",
    fields: [
      { key: "TIKTOK_PIXEL_ID", label: "Pixel ID", kind: "text", required: true },
      { key: "TIKTOK_ACCESS_TOKEN", label: "Events API access token", kind: "secret", help: "Optional. Adds server-side purchase events (Settings › Events API › Generate access token)." },
      { key: "TIKTOK_TEST_EVENT_CODE", label: "Test event code", kind: "text", help: "Only while testing in Events Manager › Test events. Leave blank otherwise." },
    ],
  },
  {
    id: "google_ads",
    name: "Google Ads tag",
    group: "marketing",
    description: "Google Ads conversion tracking in the browser: purchases (with enhanced conversions) and remarketing.",
    docsHint: "Google Ads › Goals › Conversions › your Purchase action › Tag setup › Install the tag yourself (send_to: 'AW-…/label')",
    fields: [
      { key: "GOOGLE_ADS_ID", label: "Tag ID", kind: "text", required: true, placeholder: "AW-123456789" },
      {
        key: "GOOGLE_ADS_PURCHASE_LABEL",
        label: "Purchase conversion label",
        kind: "text",
        placeholder: "AbC-D_efG-h12_34-567",
        help: "The part after the slash in send_to. Without it Google Ads still builds remarketing lists, but counts no purchases.",
      },
    ],
  },
  {
    id: "google_ads_delivered",
    name: "Google Ads delivered orders",
    group: "marketing",
    description: "Tells Google Ads which website orders were really delivered and for how much, from the server. Refused and cancelled parcels are never counted.",
    docsHint:
      "Google Ads › Goals › Conversions › New › Import › Other data sources or CRMs › Track conversions from clicks (the action id is in the URL: ctId=…). Google Cloud › IAM › Service accounts › Keys › JSON; add the service account's email to Google Ads › Admin › Access (Standard).",
    fields: [
      { key: "GOOGLE_ADS_CUSTOMER_ID", label: "Google Ads customer ID", kind: "text", required: true, placeholder: "123-456-7890" },
      { key: "GOOGLE_ADS_DELIVERED_CONVERSION_ACTION_ID", label: "Delivered purchase conversion action ID", kind: "text", required: true, placeholder: "987654321" },
      { key: "GOOGLE_DATA_MANAGER_KEY", label: "Service account key (JSON)", kind: "secret", required: true, help: "The whole JSON key file. Paste it as it is." },
      { key: "GOOGLE_ADS_LOGIN_CUSTOMER_ID", label: "Manager account ID", kind: "text", help: "Only if the service account was added to a manager account instead of the store's own account." },
    ],
  },
  {
    id: "clarity",
    name: "Microsoft Clarity",
    group: "marketing",
    description: "Heatmaps and session recordings, after the shopper accepts tracking.",
    docsHint: "clarity.microsoft.com › Settings › Overview › Project ID",
    fields: [{ key: "CLARITY_ID", label: "Project ID", kind: "text", required: true }],
  },
  {
    id: "tracking_consent",
    name: "Tracking consent",
    group: "marketing",
    description: "When the Meta / TikTok pixels, the Google Ads tag and Clarity may run in a shopper's browser. Server-side purchase events are not affected.",
    docsHint: "Your privacy policy should say which one this store uses",
    fields: [
      {
        key: "TRACKING_CONSENT",
        label: "Trackers run",
        kind: "select",
        options: TRACKING_CONSENT_OPTIONS,
        help: "\"Ask first\" runs nothing until the shopper taps Allow. \"Unless declined\" runs them from the first page; Decline stops them for good.",
      },
    ],
  },
  {
    id: "google",
    name: "Google sign-in",
    group: "signin",
    description: "\"Continue with Google\" for customers and invited staff.",
    docsHint: "Google Cloud console › APIs & Services › Credentials › OAuth client ID (Web)",
    fields: [{ key: "GOOGLE_CLIENT_ID", label: "OAuth client ID", kind: "text", required: true, placeholder: "…apps.googleusercontent.com" }],
  },
  {
    id: "anthropic",
    name: "Claude (Anthropic)",
    group: "ai",
    description: "AI assistant for product copy, SEO and marketing text.",
    docsHint: "console.anthropic.com › API keys",
    fields: [
      { key: "ANTHROPIC_API_KEY", label: "API key", kind: "secret", required: true },
      { key: "ANTHROPIC_MODEL", label: "Model", kind: "text", placeholder: "claude-opus-5", help: "Leave blank for the default." },
    ],
  },
  {
    id: "meta-app",
    name: "Meta app (webhook)",
    group: "inbox",
    description: "Lets WhatsApp, Messenger, Instagram and Facebook comments reach the Inbox. Needed for every channel below.",
    docsHint: "developers.facebook.com › your app › App settings › Basic (app ID and app secret)",
    fields: [
      { key: "META_APP_ID", label: "App ID", kind: "text", help: "Needed for Connect WhatsApp." },
      { key: "META_APP_SECRET", label: "App secret", kind: "secret", required: true, help: "Proves each message really comes from Meta." },
      {
        key: "META_WEBHOOK_VERIFY_TOKEN",
        label: "Webhook verify token",
        kind: "secret",
        required: true,
        help: "A password of your own. Generate one, then paste it with the callback URL in your Meta app › Webhooks.",
      },
    ],
  },
  {
    id: "meta-messages",
    name: "Facebook & Instagram messages",
    group: "inbox",
    description: "Messenger chats, Instagram DMs and comments on your posts and ads.",
    docsHint: "Meta Business Suite › Settings › Page ID; a Page access token from a system user in Business settings",
    fields: [
      { key: "META_PAGE_ID", label: "Facebook Page ID", kind: "text", required: true },
      { key: "META_PAGE_ACCESS_TOKEN", label: "Page access token", kind: "secret", required: true, help: "A permanent token from a system user, with messaging and comment permissions." },
      { key: "META_IG_ACCOUNT_ID", label: "Instagram account ID", kind: "text", help: "Only if the Page's Instagram account should send DMs here." },
    ],
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    group: "inbox",
    description: "Your WhatsApp Business number in the Inbox. The WhatsApp Business app on the phone keeps working.",
    docsHint: "Meta app › WhatsApp › Embedded Signup (configuration ID) — then press Connect WhatsApp; the rest fills itself in",
    fields: [
      {
        key: "WHATSAPP_SIGNUP_CONFIG_ID",
        label: "Embedded Signup configuration ID",
        kind: "text",
        help: "From your Meta app › WhatsApp › Embedded Signup. With it (and the app ID above), Connect WhatsApp links your number.",
      },
      { key: "WHATSAPP_PHONE_NUMBER_ID", label: "Phone number ID", kind: "text", required: true, help: "Filled in by Connect WhatsApp. Not the phone number itself." },
      { key: "WHATSAPP_ACCESS_TOKEN", label: "Access token", kind: "secret", required: true, help: "Filled in by Connect WhatsApp." },
      { key: "WHATSAPP_WABA_ID", label: "WhatsApp Business account ID", kind: "text", help: "Filled in by Connect WhatsApp." },
      { key: "WHATSAPP_PIN", label: "Two-step verification PIN", kind: "secret", help: "Set by Connect WhatsApp for a new number. Keep it — Meta asks for it if the number moves." },
    ],
  },
  {
    id: "inbox-ai",
    name: "AI replies",
    group: "inbox",
    description: "Claude reads each new message and writes a reply for staff to send. Uses the Claude key under AI assistant.",
    docsHint: "Turn on auto-send after a few days of checking its drafts",
    fields: [
      {
        key: "INBOX_AI_AUTOREPLY",
        label: "Mode",
        kind: "select",
        options: [
          { value: "off", label: "Drafts only — staff send every reply" },
          { value: "factual", label: "Auto-send price, stock, delivery and order-status answers" },
        ],
        help: "Everything else always waits for staff as a draft.",
      },
    ],
  },
];

export const INTEGRATION_FIELDS: ReadonlyMap<string, IntegrationField> = new Map(
  INTEGRATIONS.flatMap((integration) => integration.fields.map((field) => [field.key, field] as const)),
);

export const INTEGRATION_KEYS = [...INTEGRATION_FIELDS.keys()];

/** Ids the browser needs (pixels, sign-in, push) — served on the public settings endpoint, never a secret. */
export const PUBLIC_INTEGRATION_KEYS = {
  metaPixelId: "META_PIXEL_ID",
  tiktokPixelId: "TIKTOK_PIXEL_ID",
  googleAdsId: "GOOGLE_ADS_ID",
  googleAdsPurchaseLabel: "GOOGLE_ADS_PURCHASE_LABEL",
  clarityId: "CLARITY_ID",
  googleClientId: "GOOGLE_CLIENT_ID",
  vapidPublicKey: "WEB_PUSH_PUBLIC_KEY",
  trackingConsent: "TRACKING_CONSENT",
} as const;

export type PublicIntegrationIds = { [K in keyof typeof PUBLIC_INTEGRATION_KEYS]: string };

/** The installation's public runtime config with the dashboard's ids laid over it: a dashboard value wins, a blank one leaves
 * the environment's value in place. */
export function mergePublicIntegrationIds(config: PublicRuntimeConfig, ids: Partial<PublicIntegrationIds> | null | undefined): PublicRuntimeConfig {
  if (!ids) return config;
  const merged = { ...config };
  for (const field of Object.keys(PUBLIC_INTEGRATION_KEYS) as (keyof PublicIntegrationIds)[]) {
    const value = ids[field]?.trim();
    if (value) merged[field] = value;
  }
  return merged;
}

/** `null` clears the dashboard value (the environment variable, if any, applies again). */
export const updateIntegrationsSchema = z.object({
  values: z
    .record(z.string(), z.string().trim().max(4096).nullable())
    .refine((values) => Object.keys(values).length > 0, "Nothing to save")
    .refine((values) => Object.keys(values).every((key) => INTEGRATION_FIELDS.has(key)), "Unknown integration setting")
    .refine(
      (values) =>
        Object.entries(values).every(([key, value]) => {
          const options = INTEGRATION_FIELDS.get(key)?.options;
          return !options || value === null || value === "" || options.some((o) => o.value === value);
        }),
      "Unknown option",
    ),
});

export type UpdateIntegrationsInput = z.infer<typeof updateIntegrationsSchema>;

/** The default IP Call BD server. The web app's Content-Security-Policy allows its WebSocket. */
export const IPCALL_DEFAULT_SERVER = "talk.ipcall.bd";

/** The store's IP Call BD line, for an admin's browser to register with (GET /api/settings/phone-line). The password has
 * to reach the browser because SIP over WebRTC registers from there, so only staff who may read orders get it. */
export type PhoneLine =
  | { configured: false }
  | { configured: true; websocketUrl: string; domain: string; extension: string; password: string };

/** Import past chats: how far back to copy Messenger / Instagram conversations into the Inbox. */
export const metaHistoryImportSchema = z.object({ days: z.number().int().min(1).max(90) });
export type MetaHistoryImportInput = z.infer<typeof metaHistoryImportSchema>;

/** What Meta's Embedded Signup hands the browser (Settings › Integrations › Connect WhatsApp). `coexistence` = the number
 * stays on the WhatsApp Business app; a coexistence finish carries only the WABA id, so the phone number id is optional. */
export const whatsAppConnectSchema = z.object({
  code: z.string().trim().min(1).max(4096),
  wabaId: z.string().regex(/^\d{5,30}$/, "Invalid WhatsApp Business account ID"),
  phoneNumberId: z.string().regex(/^\d{5,30}$/).optional(),
  coexistence: z.boolean(),
});
export type WhatsAppConnectInput = z.infer<typeof whatsAppConnectSchema>;

export interface WhatsAppConnectResult {
  view: IntegrationsView;
  phoneNumber: string | null;
  /** Steps that didn't complete but don't block messaging (e.g. the one-time history sync was refused). */
  warnings: string[];
}

/** Where a field's effective value comes from. */
export type IntegrationValueSource = "dashboard" | "server" | "none";

export interface IntegrationFieldState {
  key: string;
  source: IntegrationValueSource;
  /** The value for text/select fields. Secrets never leave the API — only `hint` (last 4 characters). */
  value: string | null;
  hint: string | null;
  /** A dashboard value exists but cannot be decrypted (the server's encryption key changed) — re-enter it. */
  unreadable?: boolean;
}

export interface IntegrationState {
  id: string;
  /** Every required field has a value. */
  configured: boolean;
  fields: IntegrationFieldState[];
}

export interface IntegrationsView {
  integrations: IntegrationState[];
  /** Base of the Steadfast Notify URL (append the webhook token). */
  steadfastWebhookUrl: string;
  /** Callback URL for the Meta app's Webhooks (WhatsApp, Messenger, Instagram, Page feed). */
  metaWebhookUrl: string;
}
