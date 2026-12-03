# Ad signal programme: better data to Meta, Google and TikTok for every store

> **Status 2026-12-04:** Phases 0, 1, 2, 4 and the signal-health page of 7 are built (uncommitted, see §9). Phases 3 and 5,
> Google spend into Finance and the deprecation job are not. §2 and §3 were corrected after the build (see the notes there).

**Goal:** Every store (Asif Zone, Nasihamart, Tahafi) sends the ad platforms the signals the big advertisers send:
what was really *delivered and kept*, who the buyer was (hashed), which exact product, and how much it was worth. Then
the ads learn to find buyers who accept parcels, not people who only place COD orders, and remarketing shows each person
the right product.

**Spec:** Owner request 2026-12-04 (chat): look at the ERP and every store's data, research how companies do it,
plan the best data sharing for all stores, keep it all up to date.

## 1. What the ERP already does (2026-12-04)

| Signal | Meta | TikTok | Google |
|---|---|---|---|
| Browser events (view, cart, checkout, lead, purchase) | Pixel | Pixel | gtag (added 2026-12-04, uncommitted) |
| Server copy of every event (dedup by event id) | CAPI | Events API | none |
| Server Purchase at order time (outbox) | yes | yes | none |
| Hashed email / phone / name / district | yes | email, phone | enhanced conversions (browser) |
| Click id kept for the server | `_fbc` cookie at request time | `ttclid` cookie 7 days | none (gtag cookie only) |
| Event when the parcel is delivered | **no** | **no** | **no** |
| Retract cancelled / refused / returned | **no** | **no** | **no** |
| Product catalog feed | **no** | **no** | `/feeds/google-merchant.xml` (uncommitted) |
| Customer lists (buyers, repeaters, refusers) | **no** | **no** | **no** |
| Ad spend into Finance | yes | yes | **no** |

Building blocks already in place: the outbox (`domain/outbox`), `CustomerFact` (lifetime spend, orders, cancels, tags),
order risk score (Smart Analytics D), courier status sync (Steadfast), the channel classifier, variant ids as content ids
everywhere, and consent (`lib/pixels/consent.ts`).

## 2. What the data says

Source: the local copy of Asif Zone (`golive_rehearsal`, 1,042 orders, 2026-08-11 → 2026-10-23). Aggregate counts only.
Nasihamart and Tahafi were not checked: no access from this machine (see §7, decision 4).

| Fact | Number | What it means for ads |
|---|---|---|
| Cash on delivery | 1,037 of 1,042 (99.5%) | A "Purchase" today is a promise, not money |
| Delivered (full) | 657 (63%); +44 partial | ~1 in 3 reported Purchases never became full revenue |
| Cancelled | 171 (16%): 91 before booking, 80 after (refused at the door or courier-cancelled) | The ads are being rewarded for these |
| Orders from Facebook-tagged visits | 519 of 1,041; 79.4% of *closed* orders delivered | No-UTM visits: 81.1%. Only slightly worse (an earlier draft counted still-open orders and showed 60% vs 67%) |
| Email on the order | 488 (47%) | Phone is on 100%: phone is the main match key |
| Repeat buyers (by phone) | 42 of 995 (4%) | Exclude recent buyers; build lookalikes from the few repeaters |
| Average delivered order | ৳907 (median ৳770) | |
| Catalog | 20 products, 114 variants | Small: a feed and catalog ads are easy to keep right |

Order volume is about 100 a week, about 68 delivered. Delivery takes a median 2.4 days; 97.7% are delivered within 7 days. That is enough for the account to learn from delivered orders,
but close to Meta's suggested ~50 per ad set per week, so not for many small ad sets at once.

## 3. How the big advertisers do it (research, 2026)

1. **Server-side first, browser as backup.** Pixel + server API with one event id. Already done for Meta and TikTok.
2. **Report the real outcome.** COD sellers in Bangladesh and the Middle East send a second "delivered" purchase from
   the server when the courier confirms it, and optimize campaigns on it once volume allows. Meta accepts an
   `event_time` at most **7 days** old. The delivered event's time is the delivery moment and it is sent then, so no
   order is lost to this rule. Google accepts offline conversions up to 90 days after the click.
3. **Correct the mistakes.** The Google Ads API could retract or restate a conversion by transaction id, but the Data
   Manager API (the only route for new adopters) has no retraction: a repeat with the same transaction id only restates
   the value. So the fix everywhere is the same: a separate "Delivered purchase" conversion that only delivered orders
   ever reach. TikTok custom events count for reports and audiences but cannot be an optimization goal.
4. **Value, not count.** Value-based bidding with profit (POAS) instead of revenue. Google treats profit margin and
   lifetime value as valid values. Meta has no profit objective, so advertisers send a margin-based value and set a
   minimum ROAS. Phase in over several weeks; it needs roughly 30–50 conversions in the window.
5. **Match keys.** External id on every event; `fbc`/`fbp` stored with the order so a later server event still carries
   the click; phone in E.164 (`+8801…`). Google merged enhanced conversions for web and leads into one setting
   (April 2026).
6. **Catalog = remarketing.** Event content ids must exactly match the catalog ids (Meta wants >90% catalog match).
7. **First-party audiences.** Daily sync of customer lists: buyers (exclude), high-value repeaters (lookalike seed),
   lapsed buyers (win-back). Google now requires the **Data Manager API** for new Customer Match and offline conversion
   uploads: the Google Ads API stopped taking new adopters in 2026. Lists can be targeted from 100 members.
8. **Sharing between brands happens inside the ad platforms, and only within one business.** Meta shares audiences
   between ad accounts of the same Business Manager; different businesses need a partner relationship and must affirm
   the Custom Audience terms. Google Customer Match data must stay inside one managed account group. Not used here:
   the three stores have different owners.

## 4. Principles for this codebase

- **Per store, always (D18 stays).** The three stores have three different owners (owner, 2026-12-04). Each store sends
  its own data to its own pixel and ad accounts, under its owner's Business Manager / Google Ads account. No customer
  data, list, audience or per-store number ever goes to another store, inside the ERP or inside the ad platforms. What
  the stores share is the code: every improvement here ships to all three, each with its own credentials.
- **One send path:** the outbox. Every new server event is an outbox intent written in the same transaction as the fact
  (order delivered, cancelled…). Retries, dedup and monitoring come for free.
- **Hash on the server, send only what is needed,** only after the store's consent rule allows it, and say so in the
  privacy policy.
- **Inert until configured.** Every new sender does nothing until its credentials are in Settings › Integrations.
- **Never change what an ad optimizes for automatically.** The ERP sends signals; the owner picks the campaign goal.

## 5. Phases

### Phase 0. Fresh numbers from all three stores (read-only)
`apps/api/scripts/ads-signal-audit.ts`: aggregate-only report per store (orders, COD share, delivered / refused /
cancelled rates, days to deliver, share delivered within 7 days, email and phone coverage, repeat rate, channel split,
catalog size). No names, phones or emails leave the server. Run on each store (decision 4). **Decides:** whether the
7-day Meta window holds, and which stores have enough volume for delivered optimization.

### Phase 1. Keep the click with the order
- New `OrderAttribution` row per order, written at checkout: `fbc`, `fbp`, `ttclid`, `ttp`, `gclid`, `gbraid`,
  `wbraid`, IP, user agent, landing URL, UTM, visitor id, consent state.
- Storefront keeps `gclid` / `gbraid` / `wbraid` in a first-party cookie for 90 days (after consent), like `ttclid`.
- Delete IP and user agent after 90 days (a nightly job); keep the rest for reporting.
- Tests: written in the order's transaction; absent without consent; purge job.

### Phase 2. Report what really happened (the main win)
When the courier sync moves an order to DELIVERED, PARTIALLY_DELIVERED, CANCELLED-after-booking or RETURNED, write an
outbox intent:

| Outcome | Meta CAPI | TikTok Events API | Google (Data Manager API) |
|---|---|---|---|
| Delivered | custom event `DeliveredPurchase`, value = order total, event time = delivery | custom event `DeliveredPurchase` (reports and audiences only) | conversion to a separate "Delivered purchase" action (import from clicks): gclid / gbraid / wbraid + hashed email, phone |
| Partial | `DeliveredPurchase` with the kept value (collected amount, else kept lines) | same | same, kept value |
| Refused / returned / cancelled | nothing | nothing | nothing: they never reach the delivered action |

- The placed-order Purchase stays as it is (fast signal, high volume). The delivered event is a second conversion the
  owner can switch a campaign to (decision 2).
- Every send (or skip, with its reason) is logged once per order and platform in `AdSignal`.
- Settings › Integrations gains Google Data Manager credentials (service account) per store.
- Tests: one intent per delivery; idempotent per order + platform; partial value; phone orders skipped; failures logged.

### Phase 3. Profit as the value (optional, after Phase 2 runs 3–4 weeks)
- Value = delivered revenue − product cost (variant `costPrice` / cost sheet) − courier charge. Computed on the server,
  never in the browser.
- Sent on the delivered events only; the placed-order Purchase keeps revenue so reports stay comparable.
- Needs costs filled in for every variant: the audit lists the gaps first.

### Phase 4. Catalogs for all three platforms
- Commit the Google Merchant feed. Meta and TikTok both read the same Google-format XML, so one feed serves all three.
- Add `custom_label_0..4`: margin band, best seller, low stock, new arrival, refusal-prone. Lets the owner split
  campaigns without editing anything in the platforms.
- Signal-health check: Meta catalog match rate via its API (>90% target).

### Phase 5. Customer lists (per store, daily)
Built from `CustomerFact` and the risk score, hashed phone + email, synced by a nightly job:

| List | Use |
|---|---|
| Bought in the last 30 days | exclude from prospecting |
| Delivered 2+ times or top 20% spend | lookalike / similar-audience seed, value-based |
| Refused 2+ parcels | exclude everywhere |
| Lapsed 60–180 days | win-back |
| Lead (phone typed, no order) in 14 days | remarketing |

Meta Custom Audiences API, Google Customer Match via the Data Manager API, TikTok custom audiences. Mirror mode: people
leave a list when they stop qualifying.

### Phase 6. Across stores — dropped
The three stores have different owners, so no audience, list or customer data is shared between them, not even through
the ad platforms (Meta partner sharing or a shared Google manager account would hand one owner's customers to another).
Each phase above is built once and switched on per store from its own Settings › Integrations.

### Phase 7. See it working and keep it current
- **Signal health page** (Analytics › Marketing): per platform and per day, events sent / failed, share of orders with a
  click id, and the latest skipped or failed reports with their reason. Later: Meta event match quality and catalog match
  rate from their APIs.
- **Google Ads spend into Finance** (like Meta and TikTok), so "Ad returns" covers Google.
- **Up-to-date APIs:** every API version in one config (`META_API_VERSION`, TikTok v1.3, Data Manager v1), a weekly job
  that records deprecation warnings from responses and raises a bell notification, and a check in this doc each quarter.

## 6. Order and size

| Phase | Size | Depends on |
|---|---|---|
| 0 Audit | small | access |
| 1 Attribution | medium | — |
| 2 Real outcomes | large | 1 |
| 4 Catalogs | small | — |
| 7 Health + Google spend | medium | 2 |
| 5 Customer lists | large | — |
| 3 Profit value | medium | 2 + costs |

Suggested build order: 0 → 1 → 2 → 4 → 7 → 5 → 3. Each phase is one PR with its own tests.

## 7. Owner decisions (before building)

1. ~~Same owner?~~ **Decided 2026-12-04: three different owners.** No cross-store sharing (Phase 6 dropped). Each
   store's owner also decides for their own store whether to switch on Phases 2, 3 and 5, and their privacy policy must
   say the store shares hashed contact details and order outcomes with its ad platforms.
2. **Optimize on delivered?** Keep campaigns on Purchase and add "Delivered purchase" as a second goal to test on one
   campaign first (recommended), or switch everything once Phase 2 is live.
3. **Profit as value?** Later (Phase 3), after costs are complete.
4. **Fresh data:** run the Phase 0 audit on each store yourself, or give this machine a read-only way in. The read-only
   SSH key exists, but its user and how it should be used are not documented.

## 8. Sources

- Google: [offline conversion imports](https://support.google.com/google-ads/answer/2998031?hl=en), [changes to offline click conversion import in the Google Ads API (2026-05)](http://ads-developers.googleblog.com/2026/05/changes-to-offline-click-conversion.html), [Data Manager API GA](https://developers.google.com/ads/blog/posts/2025/12/the-data-manager-api-is-now-generally), [Customer Match changes (2026-03)](https://developers.google.com/ads/blog/posts/2026/03/changes-to-customer-match-support-in), [conversion adjustments](https://support.google.com/google-ads/answer/7686447?hl=en), [upload adjustments](https://developers.google.com/google-ads/api/docs/conversions/upload-adjustments?hl=en), [Customer Match policy](https://support.google.com/adspolicy/answer/6299717)
- Meta: [CAPI best practices](https://developers.facebook.com/documentation/ads-commerce/conversions-api/best-practices), [server event parameters (7-day event_time)](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/server-event), [offline events](https://developers.facebook.com/docs/marketing-api/conversions-api/offline-events), [catalog integration for value optimization](https://developers.facebook.com/documentation/ads-commerce/conversions-api/guides/value-optimization-for-profit/catalog-integration), [pixel for Advantage+ catalog ads](https://developers.facebook.com/docs/meta-pixel/get-started/advantage-catalog-ads), [custom audiences](https://developers.facebook.com/documentation/ads-commerce/marketing-api/audiences/guides/custom-audiences), [sharing custom audiences](https://developers.secure.facebook.com/docs/marketing-api/business-manager/asset-management/share-custom-audiences)
- TikTok: [Events API](https://ads.tiktok.com/resources/help/article/events-api), [offline events](https://ads.tiktok.com/resources/help/article/about-events-api-for-offline?lang=en), [audience sharing](https://ads.tiktok.com/help/article/shared-audience?lang=en)
- COD practice (vendor blogs, not official): [Pixelfly](https://pixelfly.io/blog/track-cod-orders-delayed-purchases-facebook-ads-bangladesh), [TagLinc](https://taglinc.com/blog/meta-conversions-api-bangladesh), [LeadDone](https://www.myleaddone.com/blog/meta-conversions-api-cod/)
- Value / POAS (vendor blogs): [productmetrics.io](https://www.productmetrics.io/blog/poas-conversion-value-bidding), [adlibrary](https://adlibrary.com/posts/poas), [oxedent](https://oxedent.co.uk/value-based-bidding-ecommerce/)

## 9. Build log (2026-12-04)

| Phase | State | Where |
|---|---|---|
| 0 Audit | built; run on each store's server | `apps/api/scripts/ads-signal-audit.ts` |
| 1 Attribution | built | `OrderAttribution` (migration `20270104100000_ad_signals`), `lib/ad-signals/attribution.ts`, storefront `lib/pixels/click-ids.ts`; IP and user agent wiped after 90 days by the daily outbox cleanup |
| 2 Delivered purchase | built | `lib/ad-signals/delivered.ts` + `intents.ts`, consumers `meta-capi-delivered`, `tiktok-events-delivered`, `google-ads-delivered`, `providers/events/google-data-manager.ts`, `AdSignal` log |
| 4 Catalog | built | `/feeds/google-merchant.xml` with custom labels 0–3 (offer, stock, new arrival, price band). Margin and refusal labels wait for Phase 3 |
| 7 Signal health | page built | Analytics › Marketing › Ad signals (`ad-signals.service.ts`, `ad-signals-view.tsx`). Google spend and the deprecation job: not built |
| 5 Customer lists | not built | |
| 3 Profit value | not built | |

### Review of the first build (2026-12-04) and what changed

| Found | Fixed by |
|---|---|
| Consent was guessed from the presence of ad cookies; a declined shopper's IP, user agent and hashed contact still went to Meta and TikTok | Storefront mirrors the effective choice into `az_ad_consent`; `OrderAttribution.consent` (GRANTED / DENIED / UNKNOWN); only GRANTED is reported; without consent nothing but the decision is stored; declining deletes the Google click ids |
| "Once per order" rested on the outbox row, deleted after 30 days; a test send would have blocked the real one | `AdSignal` is the ledger: a real SENT row is final, a test send is marked `test` and does not count |
| Event time was the moment the worker ran, drifting with retries; Meta's 7-day limit unguarded | The intent carries the delivery moment (fallback: the order's status history); Meta skips past 7 days with a reason |
| Full delivery reported the order total even when the courier collected something else | Value = collected amount when reported, else total / kept lines |
| Platform, kind and status were free text; AdSignal had no foreign key | Postgres enums and a cascading relation to Order |
| TikTok's user block was copied in three places | One `tiktokUser()` (lib/tiktok/user.ts) for browser events, Purchase and DeliveredPurchase |
| Event building and sending in one module, untestable without a DB | Pure builders in `events.ts` with unit tests; `delivered.ts` does I/O only |

**Open decision for each store's owner:** the existing placed-order server Purchase (Meta and TikTok, built before this
programme) still sends without checking the consent choice. Making it follow `OrderAttribution.consent` too is a small
change, but it lowers the Purchase count those platforms see, so it is the owner's call.
