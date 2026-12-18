# Courier bridge — Steadfast without opening the panel

Status: 2026-12-19, branch `feat/courier-bridge`. Owner asked: what can the site take from Steadfast, what can be done
without the panel, COD changes, return scan ↔ Steadfast accept, payouts — "do every part the best way".

## 1. What Steadfast gives us (checked 2026-12-19)

Official API (Postman collection 26211192/2sAYJ1mhpk, 14 requests) — used ✅ / new here 🆕:

| Endpoint | Use |
|---|---|
| ✅ `POST /create_order`, `/create_order/bulk-order` | booking |
| ✅ `GET /status_by_cid`, `/status_by_invoice` | status sweep + webhook verification |
| ✅ `GET /payments`, `/payments/{id}` | payout import (finance autopilot) |
| ✅ `GET /get_balance`, `/get_return_requests`, `/fraud_check/score/{phone}` | balance, courier costs, delivery score |
| 🆕 `GET /trackings_by_invoice/{invoice}` | full parcel timeline (rider notes, edits) on the order page |
| 🆕 `POST /create_pickup_request`, `GET /police_stations` | "Call a pickup" from the site |
| 🆕 `POST /create_return_request` | ask Steadfast to bring a delivered parcel back |

**Not in the API** (panel only): changing COD / address / phone, cancelling a parcel, approving
`*_approval_pending`, accepting a return list, requesting a payout. Steadfast's terms say payouts are requested
only in the merchant panel.

Webhook (live on Asif Zone, last 30 days): `tracking_update` 2,617 · `delivery_status` 2,072 · `return_status` 513 ·
`consignment_update` 207 · `return_list_accepted` 72 · `pickup_request` 34 · `cancel_request` 10 · `payment_request` 3.
Before this branch only the first two and the COD part of `consignment_update` were used.

Payload facts (read-only SQL 2026-12-19):
- `return_list_accepted` — `{item_count, status: 3, updated_at, consignments: [{consignment_id, invoice, tracking_id}]}`,
  no top-level consignment. **Always arrives before our scan** (12 of 12 lists: 0 scanned before accept) and
  some parcels are never scanned (15 Dec: 16/20, 18 Dec: 0/18).
- `return_status` — `return_status`: `processing` → `assigned` (rider bringing it) ; `tracking_message`.
- `cancel_request` — `cancel_request_id, reason_id, verify_status, note` (rider's words, often Bangla);
  verify_status 3 = approved (all such parcels became cancelled).
- `consignment_update` — `changed: [...]` of `cod_amount | cus_address | cus_phone | cus_name | note | invoice |
  policestation_id` with `values`.
- `pickup_request` — `pickup_request_id, pickup_location, estimated_qty`; `payment_request` — `payment_request_id,
  amount, method`.

## 2. Design rules

- The panel stays the place for panel-only actions. The site **tells staff exactly what to do there, opens the
  right panel page in one tap, and confirms by itself (webhook) that it was done.** No stored panel password,
  no browser robot (ToS, OTP, breakage) unless the owner later asks.
- Nothing changes money or stock automatically. Stock still comes back only through scan + inspection;
  a door shortfall still goes through Collected less.
- Every new event is kept even when no order matches (account-level events).
- One shared codebase: works for Asif Zone, Nasihamart and Tahafi; a store with no webhook sees an honest empty state.

## 3. What is built

1. **Webhook signals** (`courier-signals.ts`): `return_status` → `Order.courierReturnStatus/At`; `cancel_request`
   → `Order.courierCancelRequest*`; `consignment_update` (address/phone/name/note) → timeline lines;
   `return_list_accepted` → `CourierReturnHandover` + parcels. Backfill from the webhook log.
2. **Courier desk** `/admin/orders/courier` (phone-first): Do in the panel (approvals, cancel requests, COD changes
   asked from the site), Returns coming back (with rider), Steadfast handed back vs scanned (missing parcels),
   Money (balance, payouts ready/paid, payout requests), Pickups (last requests + Call a pickup).
3. **COD change from the site**: order page "Change COD in Steadfast" → reason + new amount → `CourierCodRequest`
   (PENDING) → copy amount + open the panel parcel → the `consignment_update` that sets that amount closes it (DONE).
   Collected less shows the approved reason next to a matching shortfall.
4. **Parcel timeline** on the order page from `trackings_by_invoice` (cached 5 min).
5. **Return request** button on delivered orders (`create_return_request`, confirm first).
6. **Call a pickup** (`create_pickup_request`) with pickup settings (address, phone, police station).
7. Letter to Steadfast asking for the missing API (`docs/STEADFAST_API_REQUEST.md`).
