# Orders — how the work actually goes (walkthrough, 2026-12-17)

The owner asked for the Orders area to be thought through as a person doing the work: what they look for, when they
call, what is in front of them during and after a call, how they make a repeat customer's next order, and what the
notification panel shows. This walkthrough was done on the live build (1512f573) on a 390px phone and a 1366px laptop,
with a fresh Pending order, plus the call panel rendered in its ringing / on-call / ended states.

## The jobs, in the order a day runs

| # | Job | How often | What the person needs in front of them |
|---|-----|-----------|----------------------------------------|
| 1 | See new orders arrive | all day | a count, the newest at the top |
| 2 | Confirmation call | ~3,600 calls / 60 days on Asif Zone | name, number, **what they ordered (size)**, **amount at the door**, address — then one tap for what happened |
| 3 | Incomplete checkouts | daily | who left, what was in the bag, call button |
| 4 | Repeat customer orders again (phone/chat) | daily | their last name + address already filled, pick the product |
| 5 | Pack, book, dispatch | evening | in-stock list, labels, scan |
| 6 | After delivery | weekly | returns, part deliveries |

Call outcomes recorded on Asif Zone, last 60 days: Confirmed 2,160 · No answer 1,033 · Phone off 256 · Busy 141 ·
Declined 25 · Call back later 13 · Wrong number 7 · Will confirm later 7 · Other 0. Four buttons cover 99% of calls.

## What was in the way

| # | Where | Found | Effect on the work |
|---|-------|-------|--------------------|
| 1 | Call panel, phone | The moment the customer picks up, the panel shrinks to a slim bar — the read-back (items, size, amount, address) disappears, even when the order is not open underneath. | The person loses the script exactly when they start talking. ("কল গেলে কলের পেজটাই সামনে শো করতেছে না") |
| 2 | Call panel, laptop | Calling mode covered the laptop's call column. | Fixed in PR #264. |
| 3 | Call panel, both | "Confirmed / Call back later" only appear after hanging up. | The customer says yes on the call, but the tap has to wait — and is forgotten when the next call starts. |
| 4 | Order page, phone | A Pending order opens with the progress steps, the action row and the customer card first; the call card with the read-back starts on the second screen. | Scroll before every call. |
| 5 | Call card | Ten outcome buttons in equal weight. | The four used 99% of the time compete with six rarely used ones. |
| 6 | Order page | Empty "Changes" and "Problems & exchanges" cards each take a card with a paragraph. | The page is ~5 phone screens long; real content is buried. |
| 7 | Customer page / order page | No "New order for this customer". New order already fills name + last address from `?phone=`, but nothing links to it. | Staff retype the customer, or copy the number by hand. |
| 8 | Notification panel | The same alert ("3 orders from 0171… in 10 minutes") is listed once per occurrence. | The Important tab fills with repeats; real items scroll away. |
| 9 | Orders menu | Calls / Incomplete / Packing were in a second tab row under "Work line". | Fixed in PR #264 — one row again. |

## What changes

1. **The call stays open while you talk.** On a phone the panel only shrinks after pick-up when that order is already on
   the screen (its page, the list drawer or calling mode). Otherwise the read-back stays in front of you.
2. **Record the outcome during the call.** Once the customer has picked up, "Confirmed" and "Call back later" are in the
   call panel right away; after saving, the panel says so and the call carries on until you hang up.
3. **Pending order, phone: the call card comes first** — call button, read-back, outcomes — then the customer and the
   courier record. Other orders keep the usual order.
4. **Outcomes by use:** Confirmed (full width), then No answer · Phone off · Busy · Cancel order, and "More" for the
   rest (Call back later, Will confirm later, Wrong number, Other, later day).
5. **Empty sections step aside:** "Changes" shows nothing until there is a change; "Problems & exchanges" is one line
   with its button until something is reported.
6. **New order for this customer** on the order page's customer card and on the customer page: opens New order with their
   number, which fills their name and last address.
7. **Notifications grouped:** the same alert repeated shows once with "×N", newest time; opening it marks them all read.

## Not changed (deliberately)

- No new pages, no new menus, no change to what each outcome does on the server.
- The read-back content (items, amount, address) — it was already right; it was only out of sight.
