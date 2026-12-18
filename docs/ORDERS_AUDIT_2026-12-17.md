# Orders page — code audit (2026-12-17)

Owner brief: audit every piece of code on the ERP's Orders page, find mistakes, say how it could be written better,
research what makes order work easier, and implement it.

## What was read

The Orders workspace (`/admin/orders`): `app/admin/(shell)/orders/page.tsx` (composition), `use-orders-list-state.ts`
(URL state), `orders-filter-bar.tsx`, `orders-list.tsx` (table + phone cards), `orders-bulk-bar.tsx`,
`use-order-commands.tsx` (every mutation), `order-detail-panel.tsx` (drawer + full page) and the server's courier booking
(`apps/api/src/modules/courier/courier.service.ts`). The whole area is ~14,000 lines across 60+ files.

## Verdict

The code is in good shape: state lives in the URL (links and Back work), every command is in one hook, rules come from
`@clothing-brand/shared` and the API, a double courier booking is blocked on the server (`claimCourierBooking` before
`createShipment`, guarded by `reliability.guard.test.ts`), failed loads never read as "no orders", the list holds still
while the admin reads, keyboard shortcuts exist (J/K, Enter, X, P, B, L, `/`), duplicates and COD risk are flagged.

## Findings and what was done

| # | Finding | Where | Done |
|---|---|---|---|
| 1 | **Both layouts built for every order.** The 10-column table and the phone cards were both rendered and one hidden with CSS — on a phone at 50 rows per page, 100 order blocks with their menus and badges. | `orders-list.tsx` | Fixed: the screen width is read once; only the visible layout is built (both only on the very first paint, before rows exist). |
| 2 | **Bulk "Book courier" offered for orders that can't be booked** (already booked, closed, on hold): a confirm, then a list of refusals. | `orders-bulk-bar.tsx` | Fixed: it books only the bookable ones and says "3 of 5"; hidden when none can be booked. Same for "Rider took these" (only booked parcels). |
| 3 | **No quick dates.** "Placed from / to" needed two date pickers for "today" or "yesterday". | `orders-filter-bar.tsx` | Added one-tap Today · Yesterday · Last 7 days · This month · Last month (`date-presets.ts`, unit-tested across month and year ends). |
| 4 | **No sense of value in a selection.** A rider handover or a courier batch is checked against money. | `orders-bulk-bar.tsx` | The bulk bar shows the selection's total. |
| 5 | "order(s)" in toasts and confirms. | `use-order-commands.tsx` | "1 order" / "3 orders". |
| 6 | Invoice opened with `window.open(…, "_blank")` — the new tab could reach back to the admin tab. | `orders-list.tsx` | `noopener`. |
| 7 | The "N new orders" pill counts `total now − total then`: if one order leaves the view and one arrives, it shows 0. | `orders/page.tsx` | Fixed: the peek is newest-first and counts orders placed after the hold began (`new-arrivals.ts`, unit + e2e test). |
| 8 | New order is one 855-line component. | `orders/new/page.tsx` | Noted for a later split (no bug found). |

## Research (what makes order work easier)

- Shopify: saved views (filters + sort + columns, shared or private), bulk actions with the common ones as buttons,
  tags, an internal timeline. → Saved views, bulk actions and the timeline exist here; quick dates and the bulk
  counts above close the gaps found.
- COD shops (Shiprocket, Unicommerce, ClickPost): confirm before shipping, hold or cancel the unreachable, score risk,
  act on a failed delivery within hours. → Calling mode, Scheduled, COD risk and the "Courier issue" view exist.

Nothing here changes an order, a price, a stock figure or the API.
