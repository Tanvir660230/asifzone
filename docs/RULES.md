# Rules

Settings › Rules: **when** something happens to an order, **only if** it fits, **then** do these steps. Only the owner makes rules.
Before saving, the page shows how often the rule would have run in the last 30 days.

| When | Notes |
|---|---|
| A new order comes in | |
| An order changes status | Seven statuses |
| An order waits too long | 1 hour to 2 weeks in one status. Checked every 15 minutes, once per wait |
| A customer pays | Paid online, or recorded by staff. Not the courier's cash on delivery, a return charge or store balance |
| A customer asks for a return or exchange | Asked from their account. Returns staff make don't count |

| Only if | |
|---|---|
| Total, payment, area, where it came from, first or repeat order, delivery risk | |
| Pieces at least | All items together |
| Order tagged | One of the store's [own tags](OWN_TAGS.md) |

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
- `rule-sms.service.ts`: asks for the SMS inside the limits; the outbox consumer `rule-sms` sends it and retries a failure.

A new start needs: a trigger name, an event in `automation.intents.ts` with a key that never changes, its event type in
`domain/outbox/consumers.ts`, and the preview in `happenedSince`.
