# Calling mode

One screen for working through calls, one customer at a time: **To confirm** (orders waiting for their confirmation
call) and **Incomplete** (shoppers who left checkout, [INCOMPLETE_ORDERS.md](INCOMPLETE_ORDERS.md)). Built 2026-12-14
because moving from one confirmed order to the next pending one took a trip back to the list every time.

Route: `/admin/orders/calling` (`?queue=leads` for Incomplete). Opened from **Start calling** on Orders › Call now, on
Incomplete, and from Today's confirm step. Needs `orders.manage`.

## To confirm

- Each customer is **claimed** for the operator (`POST /api/orders/confirmation/next`, the same claim as Take next
  call: due call-backs first, then older and bigger orders; 15 minutes), so two people never ring the same customer.
- The screen shows who (name, phone, order, total, source, customer note), the courier record, and the call panel
  (read-back with Change size / Adjust price, every outcome, Wants it on a later day).
- Writing down an outcome shows a short "done" moment, then the next customer slides in — no list in between.
- **Skip** passes a customer over for this run: the request carries `skip: [orderIds]`; the server lets go of the
  operator's claim on those and never hands them back in this run. When the queue is empty, "Call the skipped ones"
  starts again with them.
- Closing calling mode lets go of a customer taken but not called.
- Phones: who → the call → the courier record (the call needs no scrolling). Wide screens: two columns.

## Incomplete

- The due leads, best first by `leadCallPriority` (shared with the Incomplete list).
- Outcomes: **Wants it — make the order** (New order filled in; saving comes back to calling mode with a toast that
  opens the new order), **No answer**, **Call later** (1 h, 3 h, tomorrow 10:00 / 18:00), **Not interested** (reason
  or "don't call again"), WhatsApp with the bag link.
- Leads have no claim: a lead leaves everyone's queue as soon as a call is written down.

## Dial by itself

With the IP Call browser line ready, a switch in the header (remembered per device) counts down three seconds on each
new customer and calls through the browser; "Not now" stops that one. An unanswered or busy browser call on an order
writes itself down (as before), so the screen moves on by itself. This replaced the old page-to-page dialer.

## Your day

The header line counts the operator's own work today (store day): confirmation calls, confirmed, cancelled on the
call, and incomplete orders turned into orders (`GET /api/orders/confirmation/my-day`). Counts of work, not money.

## On the order page

Once a pending order is dealt with on its page — a call written down, or confirmed / cancelled through Change status
or the phone's bottom button — a bar offers **Next customer** (claims and opens the next one) and **Calling mode**.

## Code

- `apps/web/components/admin/calling/` — `calling-mode.tsx` (shell), `order-queue.tsx`, `lead-queue.tsx`, `calling-parts.tsx`
- `apps/web/components/admin/orders/detail/next-call-bar.tsx`
- `apps/api/src/modules/orders/confirmation.service.ts` — `claimNextConfirmation(adminId, { skip })`, `getMyCallingDay`
- `packages/shared/src/checkout-lead.ts` — `leadCallPriority`
- Tests: `confirmation.integration.test.ts` (calling mode), `lib/lead-call-priority.test.ts`, e2e `admin-order-confirmation.spec.ts`
