# Ad pixels (Meta + TikTok + Google Ads)

The storefront reports shopping events to Meta and TikTok through one layer, `apps/web/lib/pixels/`. Components never
call `fbq` or `ttq` themselves.

```text
business action (cart store, checkout, confirmation page, …)
        ↓
lib/pixels/index.ts      typed pixel* helpers: gating, repeat guards, one event id per event
        ↓
lib/pixels/meta.ts       → fbq   (+ server-side Conversions API for Purchase: apps/api/src/lib/meta/)
lib/pixels/tiktok.ts     → ttq   (typed TikTokEventProperties, official base code port)
lib/pixels/google.ts     → gtag  (Google Ads: purchase conversion + enhanced conversions + remarketing)
```

| File | Role |
| --- | --- |
| `index.ts` | Public API (`pixelPageView`, `pixelViewContent`, `pixelSearch`, `pixelAddToCart`, `pixelInitiateCheckout`, `pixelAddPaymentInfo`, `pixelPurchase`, `pixelCompleteRegistration`, `pixelContact`). It decides once whether an event fires, then fans it out to every configured provider. |
| `types.ts` | Platform-neutral `PixelEvent` union and the `PixelProvider` interface. |
| `meta.ts`, `tiktok.ts`, `google.ts` | Providers. They only translate. Each is inert until its pixel id is set at build time. |
| `guards.ts` | Repeat suppression (burst window, once per tab/browser) and event-id minting. |
| `consent.ts` | The single consent gate: the shopper's stored choice from the consent banner (see below). |
| `debug.ts` | Console trace of each decision (see Debugging). |
| `components/analytics/ad-pixels.tsx` | Fires PageView on first load and on every client-side route change. |

## Where each event fires

| Event | Trigger | Data |
| --- | --- | --- |
| PageView | `<AdPixels />` in the root layout, once per pathname | — |
| ViewContent | Product page mount (`TrackProductView`) | product id (`product_group`), name, price, BDT |
| Search | Search results page (`SearchSessionTracker`) | `search_string` |
| AddToCart | `useCartStore.addItem`, **after** the cart changed, with the quantity that actually landed (stock clamp), plus Buy Now | variant id, name, qty, price, value, BDT |
| InitiateCheckout | Checkout page with a rehydrated, non-empty cart; once per distinct cart per tab | cart lines, value, BDT |
| AddPaymentInfo | After the API **accepted** the order (COD placed or gateway session opened); once per cart per tab | cart lines only; no payment method or details go to TikTok |
| Purchase (browser: Meta `OrderPlaced`, TikTok `PlaceAnOrder`) | Order confirmation page, from the order **as the API returns it**: COD not cancelled, or an online payment the gateway marked PAID, created < 24h ago | order number, lines (variant id, name, qty, price), order total, BDT |
| CompleteRegistration / Contact | Email sign-up / contact form, WhatsApp, call | — |
| Lead | An incomplete order: the shopper typed a valid phone at checkout or on an `/lp` page (`useLeadCapture`, after the lead is saved); once per phone per tab | variant ids being ordered (`content_type: product`); also identifies the shopper, so every later event carries their phone |

**Purchase on confirm.** In a cash-on-delivery shop a placed order is only a promise, so the browser reports a new
order as placed (Meta custom `OrderPlaced`, TikTok standard `PlaceAnOrder`) and the real **Purchase** is sent only by the
API when the order is confirmed (leaves Pending for anything but Cancelled): Meta since 2026-12-17, TikTok since
2026-12-19 (`apps/api/src/lib/meta/confirmed-purchase.ts`). Ads optimise on orders really taken on the call.

TikTok naming follows TikTok's current spec: `Purchase` is the current name for the legacy `CompletePayment`, and Search
uses `search_string`. Currency comes from store settings (`getStoreConfig()`), never from code.

## Duplicate protection

- **PageView**: one per pathname. TikTok's SDK also tracks SPA history changes itself and dedupes an explicit
  `ttq.page()` for a URL it already counted (verified in `e2e/ad-pixels.spec.ts`).
- **React Strict Mode / remounts**: identical calls within 2s are dropped (`firedJustNow`).
- **InitiateCheckout / AddPaymentInfo**: once per cart contents per tab session (sessionStorage).
- **Purchase**, in three layers:
  1. it fires only for an order the backend reports as really completed;
  2. once per order per browser (localStorage `pixels:purchase:<orderNumber>`), which covers refresh, back button,
     revisits and a second tab;
  3. a deterministic `event_id` = `purchase_<orderNumber>` (shared `metaPurchaseEventId`), so a copy that slips past
     layer 2 (cleared storage, another device) is deduplicated by Meta/TikTok within 48h. That is also why it never
     fires for orders older than 24h.
- Gateway callbacks and webhooks never fire browser events; only the confirmation page does.

## Event ids and server-side tracking

Every business event carries one id shared by all platforms (Meta `eventID`, TikTok `event_id`). TikTok and Meta
dedupe a browser event against a server event with the same event name and id within 48h.

**Server copies of every other event.** The Meta provider posts each browser event (not Purchase) to
`POST /api/analytics/meta-event` with its event id and the shopper identity. The API forwards it to Meta's Conversions
API (`lib/meta/browser-event.ts`) and, when the TikTok Events API is configured, to TikTok (`lib/tiktok/browser-event.ts`)
— every event but PageView, since TikTok's `page()` has no event id to pair a copy with. Both copies add the request's
IP and user agent, the platform cookies (`_fbp`/`_fbc`, `_ttp`/`ttclid`, or the click id from `?fbclid=`/`?ttclid=`
on the page when the cookie isn't written yet) and the store's visitor id (`az_visitor`) hashed as `external_id`.

Both platforms also get a server-side **Purchase** for every storefront order (COD and settled online payments) when it is
confirmed, written as an outbox intent in the confirming transaction (click ids read back from `OrderAttribution`) and sent with `event_id: metaPurchaseEventId(order.orderNumber)`
(platform-neutral despite the name), so the browser and server copies collapse into one:

| Platform | Code | Outbox consumer | Matching keys sent |
|---|---|---|---|
| Meta Conversions API | `apps/api/src/lib/meta/`, `providers/events/meta-capi.ts` | `meta-capi-purchase` | hashed email, phone, name, city, customer id + visitor id; IP, user agent, `_fbp`, `_fbc` |
| TikTok Events API | `apps/api/src/lib/tiktok/`, `providers/events/tiktok-events.ts` | `tiktok-events-purchase` | SHA-256 of trimmed lowercase email and E.164 phone, hashed visitor id (customer id when none); IP, user agent, `_ttp`, `ttclid` |

`ttclid` (TikTok's ad click id) is kept by the storefront for 7 days in a first-party `ttclid` cookie when a shopper lands
from a TikTok ad (`?ttclid=…`, only after tracking consent); the API reads it from the checkout request.

**Turning on the TikTok Events API** (each store, Settings › Integrations › TikTok Pixel):

1. TikTok Ads Manager › Tools › Events › Web events › your pixel › **Settings** › Events API › **Generate access token**.
2. Paste it as *Events API access token*. The pixel id field must already hold the same pixel the browser uses.
3. To test first: copy the code from Events Manager › *Test events*, paste it as *Test event code*, place a test order,
   and check that a server `Purchase` appears. **Clear the test code afterwards** — while it is set, every server event
   (Meta or TikTok) is tagged as a test event and lands in *Test events*, not in the data the ads learn from. Outside
   production the API sends only while a test code is set.


## Meta advanced matching

Meta gets the shopper's own contact details so it can match conversions to Meta accounts. Both senders use the same
keys: email, phone, first and last name, district (`ct`), division (`st`) and country `bd`. Both normalize them with
`metaMatchKeys` in `@clothing-brand/shared`, so one shopper produces the same hash on both sides:

- **Conversions API** (`apps/api/src/lib/meta/capi.ts`): hashes the keys with SHA-256, plus `external_id` (the customer id
  and the `az_visitor` visitor id).
- **Browser Pixel** (`lib/pixels/meta.ts`): passes them as the third argument of `fbq('init')`, and fbevents.js
  hashes them before they leave the browser. `external_id` stays server-side.

`pixelIdentify()` in `lib/pixels/index.ts` records who the shopper is. It's called from:

- the signed-in customer's session (`hooks/use-current-customer.ts`)
- `pixelLead`, as soon as a valid phone is typed at checkout or on an `/lp` page
- the checkout and `/lp` order submit, just before AddPaymentInfo
- `pixelPurchase`, from the order itself, which also covers a fresh page load after a gateway redirect

The data is kept in memory for the current page load only, never in storage. It only goes out with an event that
passes the consent gate.

fbevents.js accepts user data from a repeat `init` only while the pixel has none yet. A second set is refused as
"Duplicate Pixel ID". So the first known details of a page load are attached exactly once: with the first `init`, or
with one more `init` before the next event. Verified against the real fbevents.js. Unit tests:
`lib/pixels/advanced-matching.test.ts`.

Also turn on **Automatic Advanced Matching** in Events Manager → the pixel → Settings. It reads form fields the code
doesn't send.

## TikTok advanced matching

`lib/pixels/tiktok.ts` calls `ttq.identify` with the SHA-256 (Web Crypto, in the browser) of the same email and E.164
phone the Events API hashes, plus the visitor id as `external_id`, whenever the known identity changes. Every `ttq.track`
runs through one promise chain behind a pending identify, so an event fired right after the shopper became known goes
out with their identity.

## Consent

Nothing is tracked until the shopper allows it. `components/analytics/tracking-consent-banner.tsx` asks once (only
when a pixel id or `NEXT_PUBLIC_CLARITY_ID` is configured, never on admin/preview screens) and stores the answer in
this browser (`localStorage` `az_tracking_consent_v1`); the footer's "Tracking preferences" link reopens it.
`hasAdTrackingConsent()` in `consent.ts` returns true only for a stored "granted" — no decision, a decline or blocked
storage all mean no tracking. Every event is gated there **before** any script is downloaded or any once-guard is
used, and Clarity (`lib/pixels/clarity.ts`) uses the same gate. Allowing fires the PageView for the current page;
withdrawing an earlier consent reloads the page so no loaded pixel keeps running. First-party analytics
(`PageViewTracker`) and the live-chat widget are not gated. Bump the storage key's version to ask everyone again.

The scripts load under the nonce-based Content-Security-Policy (`lib/security/csp.ts`): they are created from our
bundle, so `'strict-dynamic'` trusts them, and their beacon hosts are in `connect-src`. A new provider needs its
beacon/iframe hosts added there. The same goes for Meta's Conversions API Gateway: once a gateway is attached to the
pixel in Events Manager, fbevents.js also posts each event to the gateway host (Tahafi's: `capig.datah04.com` plus an
AWS fallback), so those exact hosts are in `connect-src` (`META_CAPI_GATEWAY`). If the gateway is moved or a store gets
its own, the browser console shows "violates the following Content Security Policy directive: connect-src" for the new
host — add it there.

## Configuration

| Variable | Where | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_TIKTOK_PIXEL_ID` | GitHub Actions secret → `docker/.env` → web build arg | e.g. `DB1ATB3C77U04C8M0SK0`. Public id. Blank = TikTok fully inert. |
| `NEXT_PUBLIC_META_PIXEL_ID` | same path | Also reused as the API's `META_PIXEL_ID`. |

`NEXT_PUBLIC_*` values are **inlined at build time**, so after changing one you must redeploy (rebuild the web image).
Setting it on a running container does nothing.

**Production setup:** GitHub → repo Settings → Secrets and variables → Actions → New repository secret
`NEXT_PUBLIC_TIKTOK_PIXEL_ID`, or:

```sh
gh secret set NEXT_PUBLIC_TIKTOK_PIXEL_ID --body DB1ATB3C77U04C8M0SK0 --repo Tanvir660230/asifzone
```

The deploy job writes it into `docker/.env`, and `docker-compose.yml` passes it to the web build. For local dev,
leave it blank in `apps/web/.env.local` so test browsing never reaches the real pixel.

## Google Ads

`lib/pixels/google.ts` loads gtag.js (after consent, like every tracker) once `GOOGLE_ADS_ID` is set in
Settings › Integrations › Google Ads tag, or the environment.

| Neutral event | Google event | Sent to |
| --- | --- | --- |
| PageView | `page_view` | the tag (`AW-…`) |
| ViewContent | `view_item`: one item per active variant, `item_group_id` = product | the tag |
| AddToCart / InitiateCheckout / AddPaymentInfo | `add_to_cart` / `begin_checkout` / `add_payment_info` | the tag |
| Search / CompleteRegistration / Lead | `search` / `sign_up` / `generate_lead` | the tag |
| Purchase | `purchase` with `transaction_id` = order number, value, items (cart data) | `AW-…/GOOGLE_ADS_PURCHASE_LABEL` |
| Contact, Funnel | not sent | |

- **Only Purchase is a conversion.** Everything else builds remarketing audiences. Without the label nothing is counted.
- **No double counting:** Google keeps one conversion per `transaction_id`; the local once-per-order guard applies too.
- **Enhanced conversions:** the shopper's email, phone (E.164, `+880…`), name and district go to `gtag('set',
  'user_data')`; gtag.js hashes them in the browser. Turn on "Enhanced conversions → Google tag" on the conversion action.
- **Item ids** are variant ids, the same `g:id` as the Merchant feed below, so dynamic remarketing shows the right item.

### Merchant Center feed

`/feeds/google-merchant.xml` (`app/feeds/google-merchant.xml/route.ts`, built by `lib/google-merchant-feed.ts`): every
published product, one row per active variant, server-resolved price/sale price and stock, variant photo first. Products
with no image are left out. A failed catalog read answers 503 so Merchant Center retries instead of delisting everything.

Setup per store: Merchant Center › Products › Feeds › add → Scheduled fetch → `https://<store>/feeds/google-merchant.xml`,
daily. Set shipping (Dhaka / outside Dhaka) and the return policy in Merchant Center itself. Link Merchant Center to the
Google Ads account to run Shopping / Performance Max.

Each row carries campaign-splitting labels filled from the store's own data: `custom_label_0` on-sale / full-price,
`_1` in-stock / low-stock / out-of-stock, `_2` new-arrival (added in the last 30 days) / regular, `_3` price band
(under-500, 500-999, 1000-1999, 2000-plus). Meta Commerce Manager and TikTok Catalog Manager read this same feed: add it
there as a scheduled data feed too.

## Delivered purchases (server, all three platforms)

Almost every order is COD, so a placed-order Purchase is a promise. When an order moves into DELIVERED or
PARTIALLY_DELIVERED (`applyOrderTransition`, any path: courier sync or by hand), the same transaction writes one outbox
intent per connected platform (`lib/ad-signals/intents.ts`), carrying the delivery moment, and the worker reports the
order (`lib/ad-signals/delivered.ts`; the events themselves are pure functions in `events.ts`):

| Platform | What is sent | Consumer |
|---|---|---|
| Meta CAPI | custom event `DeliveredPurchase`, event id `delivered_<orderNumber>`, event time = delivery; skipped if that is over 7 days ago (Meta's limit) | `meta-capi-delivered` |
| TikTok Events API | custom event `DeliveredPurchase` (reports and audiences; TikTok can't optimize on custom events) | `tiktok-events-delivered` |
| Google Data Manager API | a conversion to the "Delivered purchase" action, transaction id = order number, click ids + hashed email and phone | `google-ads-delivered` |

**Value** is real money: the amount the courier reports it collected; without one (prepaid, not reported yet) the
order total for a full delivery and the kept lines for a partial one. The placed-order Purchase is unchanged; the
delivered event is an extra conversion the owner can try as a campaign goal on one campaign first. Nothing changes a
campaign goal automatically.

**Consent.** The storefront mirrors the shopper's effective choice (what the pixels obey: the banner answer, else the
store's rule) into the `az_ad_consent` cookie on every page view and the moment it changes; checkout stores it as
`OrderAttribution.consent`. Only GRANTED orders are ever reported. A DENIED or UNKNOWN order keeps the decision and the
store's visitor id, and nothing else: no ad ids, no IP, no user agent. A browser from before the cookie counts as
GRANTED when it carries an ad cookie or click id (the storefront writes them only after Allow), else UNKNOWN. Declining
also deletes the stored Google click ids. The placed-order server Purchase (lib/meta/purchase.ts, lib/tiktok/purchase.ts)
does not check this yet; see the plan doc.

**Once per order.** `AdSignal` is the ledger: one row per order and platform. A real SENT row is final, so a re-delivery
after a correction, a duplicate courier push or a replayed intent never reports the order twice, even after the outbox
row is deleted (30 days). A test send (Meta/TikTok test event code, Google validate-only) is recorded as `test` and does
not close the ledger: the real send still happens when the store goes live. Skips and failures keep their reason;
Google's request id is kept for support tickets.

The click and browser ids are kept in `OrderAttribution` (written at checkout: `_fbc`, `_fbp`, `_ttp`, `ttclid`,
`gclid` / `gbraid` / `wbraid` from the `az_g*` cookies the storefront sets from the landing URL, IP, user agent). IP and
user agent are wiped after 90 days by the outbox worker's daily cleanup. **Analytics › Marketing › Ad signals** shows
it all: per platform sent / test / skipped / failed and the value reported, how many website orders allowed ad tracking
and carried each platform's ids, the latest problems, and the API version each connection uses.

### Google setup per store

1. Google Ads › Goals › Conversions › New › **Import** › "Manual import using API or uploads" › **Track conversions from
   clicks**. Name it "Delivered purchase", category Purchase, value "use different values". Make it a *secondary* goal
   at first. Its id (number in the URL, `ctId=`) is `GOOGLE_ADS_DELIVERED_CONVERSION_ACTION_ID`.
2. Google Cloud: create a project, enable the **Data Manager API**, create a service account and a JSON key.
3. Google Ads › Admin › Access and security: add the service account's email as a user with Standard access.
4. Settings › Integrations › **Google Ads delivered orders**: customer id (10 digits), conversion action id, the JSON
   key, and the manager (MCC) id only if access comes through one.

Outside production the API is called with `validateOnly`, so nothing is recorded; the log says "validate only".

### Audit before switching on

`apps/api/scripts/ads-signal-audit.ts` prints, from the store's own database in one read-only transaction and as
aggregates only: orders per week, COD share, outcomes of closed orders, delivered per week, days to deliver, repeat
buyers, delivery rate per UTM source, attribution coverage and products missing a cost price.

```
cd apps/api && npx tsx scripts/ads-signal-audit.ts            # last 90 days
npx tsx scripts/ads-signal-audit.ts --days 30 --json
docker compose exec api npx tsx scripts/ads-signal-audit.ts   # in Docker
```

Meta suggests about 50 conversions per ad set per week before optimizing on an event; compare that with "delivered per
week".

## Debugging and verification

**Console trace.** In development every decision is logged as `[pixels] …` (sent → which providers, suppressed as a
repeat, skipped). In production it's silent unless you opt in for your own browser:

```js
localStorage.setItem("pixels:debug", "1")   // then reload; removeItem to turn off
```

**Pixel loaded:** DevTools → Network → filter `analytics.tiktok.com`. You should see `events.js?sdkid=<your id>` once
per page load. Install the *TikTok Pixel Helper* Chrome extension for a per-page event list.

**Events:** in Network, each `api/v2/pixel` POST's payload shows `"event"`, `"event_id"` and `"properties"`.

| Check | Expected |
| --- | --- |
| Home | one `Pageview` (TikTok also sends its own `LandingPageView`, which is normal) |
| Product page | one `Pageview`, one `ViewContent` (`content_type: product_group`) |
| Add to cart | one `AddToCart` after the drawer opens, with the variant id and quantity |
| Checkout | one `InitiateCheckout`; refreshing doesn't add another |
| Place order | one `AddPaymentInfo` |
| Confirmation | one `Purchase`, `event_id = purchase_<order number>`, `order_id`, total, `BDT` |
| Refresh confirmation | no new `Purchase`, and the console trace says `suppressed — already sent` |

**TikTok Events Manager:** Assets → Events → Web events → your pixel → *Test events*. Open the site from there (or
scan the QR code), walk the funnel, and watch events arrive live. *Overview / Diagnostics* flags missing parameters
and duplicate events. Real-traffic reporting lags by up to about an hour.

**Detecting duplicates:** the same `event_id` twice in Network, two `Purchase` rows for one order in Test events, or a
duplicate warning in Diagnostics. The console trace shows why an event was or wasn't sent.

**Automated:** `apps/web/e2e/ad-pixels.spec.ts` runs the whole funnel against the real TikTok SDK while intercepting
every beacon locally (nothing reaches TikTok). It needs a build with both pixel ids set (any values) and is skipped
otherwise:

```sh
NEXT_PUBLIC_TIKTOK_PIXEL_ID=DB1ATB3C77U04C8M0SK0 NEXT_PUBLIC_META_PIXEL_ID=1234567890 pnpm --filter web build
pnpm --filter web start:e2e   # with the API on LIVE_PROVIDERS=off, as for every e2e run
pnpm --filter web test:e2e -- e2e/ad-pixels.spec.ts
```

It places one COD test order and looks it up a few times. The API's order-tracking limit is 20 lookups / 10 min, so
don't loop it many times in a row.
