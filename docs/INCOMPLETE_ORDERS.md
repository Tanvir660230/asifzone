# Incomplete orders

Shoppers who typed their phone number at checkout or on a landing page and left without ordering. Before this, only a
logged-in customer's cart could be followed up (Abandoned carts, a handful a month), while thousands of checkout visits a
month ended without an order and left nothing to call. Owner decisions of 2026-11-22.

## Capture (storefront)

- `useLeadCapture` (apps/web/hooks/use-lead-capture.ts) on the checkout page and the landing-page order form: once the
  phone is a valid Bangladeshi mobile, the form and the bag are sent (debounced 1.5 s, again on every change) to
  `POST /api/checkout-leads/capture`. Fire-and-forget; the shopper never sees an error from it.
- A short line under the phone field says the details are kept to help if the order doesn't go through (English on
  checkout, Bangla on landing pages — one language per page).
- Server (`captureCheckoutLead`): one OPEN lead per phone (partial unique index), updated in place; a field the shopper
  cleared keeps what they typed before. Not recorded: a phone that asked not to be contacted, a blocked customer, a phone
  that ordered in the last 10 minutes, a bag with nothing real in it. Never holds or touches stock.

## Work list (admin › Orders › Incomplete)

- A lead appears after **15 quiet minutes** (Asif Zone, 30 days: 94 % of orders came within 15 minutes of opening
  checkout, median 2 — waiting 30 would only add about 1 %), only inside **calling hours 10:00–21:00** store time (a lead from the
  night waits for 10:00), and disappears once **any order from that phone** exists (online, staff-entered, inbox).
- Order: due to call first; among those, best first by `leadCallPriority` (reached the address step, then how fresh,
  then cart value; a good courier record lifts, a risky number or a returner sinks to the end, each unanswered try
  lowers a little). The first due card is marked **Next up**.
- **Start calling** opens calling mode on the Incomplete queue (see [CALLING_MODE.md](CALLING_MODE.md)): one shopper at a time, in the same order.
- The 30-day report is one line above the list (left · ordered after all · brought in); open it for the reasons and sources.
- Each card: name, phone, source (and landing page), address, items (sold-out ones marked), value, how this phone's earlier orders here ended (delivered / returned / cancelled / in progress), and the Steadfast delivery check (good ≥80%, mixed 60–79%, risky <60% or any fraud report, or new to the courier). The check runs in the background every 10 minutes for new leads (5 at a time, paced for Steadfast's rate limit) and from the card's Check delivery / Recheck button.
- Search by phone or name; quick filters: Call now, Gave address, Risky (courier risky, or more returned+cancelled than delivered here).
- Actions: **Call** (tel:), **WhatsApp** (prefilled Bangla message with the resume link; logged on the lead),
  **Create order** (opens New order filled in; saving closes the lead as ordered on the call), **No answer**,
  **Call later** (in 1 h, in 3 h, tomorrow 10:00 or 18:00 — kept inside calling hours),
  **Not interested** (a reason is required — price, delivery charge, just looking… — or "asked not to call again").
- Two unanswered calls at most: the first sets the last try for the next day at 10:00, the second closes the lead.
- No automatic SMS and no automatic discount (owner: decide after 14 days of calls).

## Ending

- An order from the same phone converts the lead inside the order's own transaction (`convertLeadsForOrder`):
  `ORDERED_ONLINE`, or `ORDERED_BY_STAFF` for a staff-entered order. New order from a lead also closes it by id, in case
  the number was corrected on the call.
- Daily at 04:34 store time (`checkout-lead-sweep`): open leads older than 3 days close as `EXPIRED`; leads older than
  30 days are deleted. A do-not-contact lead is kept with only the phone number so it is never called again.

## Resume link

`/checkout/resume/<leadId>.<HMAC>` (signed like the self-confirm link). It puts the bag back (sold-out items left out),
fills the checkout form once from session storage, and opens checkout — the normal quote prices and checks everything.

## Report

The top of the page: last 30 days — left without ordering, ordered after all, money brought in, top reason for "no".

## Code

- Rules and types: `packages/shared/src/checkout-lead.ts`
- API: `apps/api/src/modules/checkout-leads/` (service, routes, signed code), cron `jobs/checkout-lead-sweep-cron.ts`
- Admin page: `apps/web/app/admin/(shell)/orders/incomplete/page.tsx`; shared lead pieces `apps/web/components/admin/leads/lead-bits.tsx`; calling mode `apps/web/components/admin/calling/`
- Tests: `apps/api/src/modules/checkout-leads/checkout-lead.integration.test.ts`
