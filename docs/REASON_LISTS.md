# Reasons staff pick

Settings › Reasons. Each list can be renamed, reordered, switched off reason by reason, and added to. A store that changes
nothing sees the built-in lists. Code: `packages/shared/src/reason-lists.ts` (rules), `apps/api/src/modules/reason-lists`
(storage and routes), `apps/web/hooks/use-staff-reasons.ts` (what a screen offers).

| List | Where it shows | Counted in |
|---|---|---|
| `cancel` | Cancel dialog, "Declined" on a call | Cancellations report |
| `hold` | Schedule sheet | Scheduled board, order history |
| `lead` | Incomplete orders, "Not interested" | Incomplete orders summary |
| `callback` | "Call back later" on an order or an incomplete order | Written words only |
| `price` | Adjust price | Written words only |
| `not_delivered` | Receiving a parcel the courier called delivered | Written words only |

## Rules

- **Own reasons count as a built-in one** on the first three lists. Reports and rules read that meaning
  (`Order.holdReason`, `CheckoutLead.reason`, the cancel report), so they never meet a word they don't know.
- **Nothing is deleted.** A reason can be switched off. A save that leaves one out keeps it, switched off.
- **Records keep the words they were given.** Hold and lead reasons are stored with the words of that day
  (`holdReasonLabel`, `reasonLabel`; null means the built-in words). Cancel reasons are the start of the cancel note; a
  renamed reason remembers its earlier words (`pastLabels`), so old notes still count.
- **"Other" on `hold` and `lead` is always offered.** On `hold` it needs a written note.
- At most 20 reasons in a list, each 2 to 40 letters, no two alike.
- Reading needs `orders.read`; changing needs `settings.manage`. Every change is in the history and can be put back;
  reasons added since then are switched off, not lost.
- Two people saving the same list: the second is told to reload (409 `REASONS_CHANGED`).

## Not here

Exchange reasons and stock count reasons decide who pays and how stock is booked, so their words stay in code.
