# System improvements log

Gaps found while doing real work, with the evidence, so each one ends in a better system instead of a manual workaround.
Add to this list whenever a task needs a workaround. Business rules, live prices and stock decisions stay with the owner.

## Done

| Date | Gap | Evidence | Fix |
|---|---|---|---|
| 2026-11-06 | Courier estimates were re-booked every sweep while a parcel waited for the order status | About 1,700 journals a day, one parcel at 14 revisions, amounts unchanged | A waiting estimate keeps its date; a new one takes the courier's first report for that booking |
| 2026-11-06 | A partial push with `cod_amount` equal to the booked COD could be taken as money collected | 999 pushed, rider collected 100 | That figure is ignored; the payout line says what was collected |
| 2026-11-06 | The same return charge could be entered twice | HV2NHQ 120 twice; CUFVSN 100 + 60 | A second charge through the courier is refused, entered or re-marked |
| 2026-11-07 | Stock counts had no “this is everything I have” marker | The last full count had to be found in old chat messages | Count › “This is everything I have” needs every item on the sheet (0 for none); Stock › Today shows the last full count’s date, size and who counted |
| 2026-11-07 | A timeline note on a RETURNED order counted as a new RETURNED move, re-dating the uncollected write-off | `loadExtras` took the latest RETURNED history row; every cancel/void note writes one | `returnedAt` is when the order last moved into RETURNED (`enteredStatusAt`), notes don’t move it |
| 2026-11-07 | Returned parcels could only be received one at a time | 121 parcels went through a script | Orders › select › More › “These came back…”: a preview, then each parcel through the scanner’s own receive; a parcel where the courier collected an item’s price is left for a person |
| 2026-11-07 | Which item the customer kept was easy to miss when one of several came back | 5 parcels could not be closed from the money alone | When the courier collected at least one item’s price, the receive screen warns and starts on “Kept some”; bulk receive leaves such parcels for a person |
| 2026-11-07 | A mistaken return charge could not be removed; only its journal was reversed by hand | HV2NHQ, CUFVSN (journals 22387, 22388) | A real `VOIDED` payment status: "Entered by mistake" on the order's Payments, with a reason; it counts nowhere and the books follow on the next sweep (docs/PAYMENT_LEDGER.md §5d) |
| 2026-11-07 | A payout for a refused parcel left the order without its return charge | 31 parcels, 3,194 found only by a hand query | Posting a payout records the return charge on every refused parcel it names, at the payout’s figure (not the webhook’s); the receive screen prefers the payout figure |
| 2026-11-07 | A return charge booked from the webhook’s `cod_amount` stayed wrong when the payout said otherwise | CV4FU4 pushed 150, payout 100 | When the payout arrives and differs, the automatic charge is cancelled (VOIDED, with the reason) and the payout’s figure recorded, once; anything a person entered is left alone |
| 2026-11-07 | A script file that failed to download (weak connection, or a page from before a deploy) left the page half-working; only a crash screen reloaded | ~90 ChunkLoadError + 35 truncated-script SyntaxErrors on product/category pages in 7 days | The error listener reloads the page once (at most once a minute) for a missing chunk or a cut-off `/_next/static` file |
| 2026-11-07 | Review dates caused a hydration mismatch on cached product pages | React #418 on /product/azhaar-elite, /product/royal-amber | "x days ago" is filled in after the page loads |
| 2026-11-07 | Wallet-extension and in-app-browser noise filled the error list | `window.ethereum…`, `Non-error thrown: {}` | Dropped as noise |
| 2026-11-07 | An EPS session expired while EPS was timing out, so a payment taken during the outage would be lost | EPS API timeouts since 11-06; 3 sessions expired with no successful verify in the logs | Before expiring, EPS is asked once more: paid → settled, no record → expired, no answer → kept open up to 24 h, then expired with an error to check in the EPS portal |
| 2026-11-07 | Inventory costing could not start on the opening day before 6 am Dhaka | `COSTING_BEFORE_OPENING`, Nasihamart 2026-11-07 | The check compares the store’s business date with the opening date |
| 2026-11-07 | A single-instance homepage section missing from the database could not be added | TRUST_STRIP on Nasihamart | It can be created once when no row of its type exists |
| 2026-11-07 | Two copies of one Steadfast webhook arriving together were both processed; the second failed to log | 51 unique-constraint errors on `CourierWebhookEvent` | The log row is written first and claims the Idempotency-Key; the second copy is a duplicate |
| 2026-11-07 | A Steadfast outage logged one error per parcel per sweep | 4,896 "HTTP 502" + 279 timeouts on 11-02..11-06 | Three failed checks in a row end the run; the rest stay due |
| 2026-11-07 | An EPS outage logged one error per stuck session every 5 minutes | 39 "Could not start the payment session" in reconciliation | The sweep stops at the first "EPS not answering" and tries again next run |
| 2026-11-18 | A Google Fonts fetch blip during `next build` failed the CI image build, so deploys fell back to building on the VPS (which once ran out of memory) | "An error occurred in next/font" on two runs the same day (44154230021, 44271165678) | The web build tries once more after 15 s, in CI and in the Dockerfile |
| 2026-12-07 | Many orders carried no district | “green road … dhakq”, “Tongi college gate”, “বাইপাইল” were not read | Common slips of “Dhaka” and well-known places (Green Road, Baipail, Dholaipar, Tongi) are read when the address names no district or thana (`guessDistrictFromAddress`) |
| 2026-12-07 | Each deploy built images on the 1-vCPU VPS | The #71 deploy was OOM-killed | CI builds the images once and the VPS only downloads them (the `images` job in ci.yml); logged here late |

## Next

| Priority | Gap | Evidence | Suggested fix |
|---|---|---|---|
| High | Nothing proves a return reached the shop | Steadfast only sends `assigned` and `processing` | Partly done 2026-11-08: the morning brief and Operations list refused parcels not scanned back after the store’s follow-up days; still open: a Steadfast return-status source |
| Low | The storefront home page is heavy on a phone | Asif Zone: 757 KB HTML (111 KB gzipped), 85 images; 341 KB of it is product data for the cards (variants 101 KB) — measured 2026-11-07; 536 KB HTML, 45 KB gzipped and 49 images on 2026-12-07 | A slim card shape (name, price, first image, stock, variant ids) passed to client cards across the 3 presets; lazy-load images below the first screen |
| Low | Meta ad spend never imports by itself | The sealed token can’t be parsed; spend comes only from CSV | Owner reconnects Meta in Settings › Integrations; the new “Ad spend missing” alert shows the gap meanwhile |
| High | A storefront change can take repeat orders without anyone noticing for hours | 2026-11-28: the quick order sheet stayed open over the confirmation page; 40 orders in 80 s from one shopper, found when a customer complained. Fixed in PR #211 (sheet closes, server dedupes same session+phone+total within 2 min, bell alert at 3 orders/phone/10 min, e2e counts order requests) | After every storefront release, check bursts for the first hours (orders GROUP BY sessionId, phone with span < 5 min); keep any new order path under an e2e that counts its POST /api/orders |
