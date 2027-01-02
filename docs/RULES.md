# Rules

Settings › Rules: **when** something happens to an order, to a product's stock, or with someone who leaves without ordering, **only if** it fits, **then** do these steps. Only the owner makes rules.
Before saving, the page shows how often the rule would have run in the last 30 days.

| When | Notes |
|---|---|
| A new order comes in | |
| An order changes status | Seven statuses |
| An order waits too long | 1 hour to 2 weeks in one status. Checked every 15 minutes, once per wait |
| A customer pays | Paid online, or recorded by staff. Not the courier's cash on delivery, a return charge or store balance |
| A customer asks for a return or exchange | Asked from their account. Returns staff make don't count |
| Someone leaves without ordering | Once per person, when they are ready to call in [Incomplete orders](INCOMPLETE_ORDERS.md): 15 quiet minutes, in calling hours, no order since |
| A product runs low | Once per product, naming the sizes that just ran low. See below |

| Only if | |
|---|---|
| Total, payment, area, where it came from, first or repeat order, delivery risk | |
| Pieces at least | All items together |
| Order tagged | One of the store's [own tags](OWN_TAGS.md) |
| How low, sold in 30 days, category | Stock rules only. A category counts the ones under it |

Someone who left has a total, an area (if they typed one), an ad, earlier orders and pieces. The other order conditions don't fit, and the form doesn't offer them.

| Then | Notes |
|---|---|
| Add a task to My work | For a person, a role or anyone |
| Give the calls to, Hold | Only while the order is not confirmed |
| Write a note, Ring the bell | |
| Put a tag on | The order, or the customer if the order is linked to one |
| Send the customer an SMS | To the order's phone, one per rule. See below |

- A rule never books a courier, changes a price, cancels an order or changes its status.
- A step that can't be done is skipped and said so in "What rules did". The other steps still run.
- Tagging doesn't start another rule, so rules can't run in circles.
- Every change is in Rule changes and can be put back.

## Stock and people who left

- These two make a task or ring the bell, nothing else. People who left get no automatic SMS (owner, 2026-11-22).
- **Low** is the product's own low number; "none left" waits for zero. It acts when a size goes from above to there. Selling on while low says
  nothing new; filling up and running low again does. What was low before the rule was saved is left alone.
- What moved the stock doesn't matter: an order, a count, a return. It is read from the stock history.
- Products filled or bought after the sale are left out: an empty shelf is normal for them.
- The task opens the product in Stock, or that one person in Incomplete orders. A person's name and phone are not copied into the task or
  the log, because an incomplete order is deleted after 30 days.
- Checked every 15 minutes. A server that was off catches up one day.

## SMS from a rule

- Goes out from 9:00 to 21:00, store time. One that comes up at night waits for the morning.
- At most 2 in 24 hours to one phone, over all rules and all its orders. The store's own order SMS are not counted.
- None to a blocked customer, and none when the order was deleted or cancelled while the SMS waited.
- The form shows how the text will read, how many SMS it is billed as (Bangla fits 70 letters in one, English 160), and about how many the
  last 30 days would have cost.
- The store's own SMS for a new, confirmed, shipped, delivered or cancelled order still goes out. The form says so on those starts.

## Where it lives

- `apps/api/src/modules/automation/automation.rules.ts`: what a rule may say and whether an order meets it. No database.
- `automation.intents.ts`: called inside the transaction of the event, and records one outbox intent when a rule waits for it.
- `automation.service.ts`: saving, preview, running. A run is unique on rule and event, so a repeated delivery does nothing.
- `automation-sweeps.service.ts`: the stock and left-without-ordering rules; `stock-crossings.ts` finds when a size ran low.
- `packages/shared/src/rule-kinds.ts`: which conditions and steps fit which start, for the server and the form alike.
- `rule-sms.service.ts`: asks for the SMS inside the limits; the outbox consumer `rule-sms` sends it and retries a failure.

A new start needs: a trigger name, an event in `automation.intents.ts` with a key that never changes, its event type in
`domain/outbox/consumers.ts`, and the preview in `happenedSince`.
