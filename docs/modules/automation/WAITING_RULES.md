# Rules that wait (ERP OS W7)

**Where:** Settings › Rules. Choose "An order waits too long" under *When*.
**Builds on:** the rules engine (`apps/api/src/modules/automation`, ERP redesign 2026-12-17) and its change history (W2).

## What it adds
Until now a rule could only act at the moment something happened: a new order, or a status change. A *waiting* rule acts when **nothing** happened for too long.
- "Still **not confirmed** after **4 hours**" → a task to call again.
- "Still **shipped** after **5 days**" → a task to check with the courier.

| Setting | Choices |
|---|---|
| Status | Not confirmed, Confirmed, Processing, Packed, Shipped (`WAIT_STATUSES`) |
| Wait | 1 hour up to 14 days (`MAX_WAIT_HOURS` = 336) |
| Only if | the same conditions as every rule |
| Then | the same safe steps as every rule. *Hold* and *who calls* are allowed only while an order is not confirmed yet. |

The steps are the same safe list as before: a waiting rule never books a courier, changes a price or cancels an order.

## How it runs
- `jobs/automation-wait-cron.ts` runs `sweepWaitingRules()` every 15 minutes, one job at a time.
- **Start of a wait:** the moment the order *entered* its current status. A repeat history row in the same status (a note, a rule's own hold) does not restart the clock (`statusStays` in `automation.rules.ts`; the sweep's SQL follows the same rule). If the order has no history row in any other status, the wait counts from when it was placed.
- **Once per wait:** each run is keyed `wait:<order>:<entered>` in the existing `AutomationRun (ruleId, eventKey)` unique key. An order that leaves the status and comes back starts a new wait.
- **No flood on switch-on:** a sweep only picks up waits that ran out after the rule was last saved, and in the last 24 hours. At most 100 orders per rule per sweep; the rest go in the next sweep.
- **Preview:** "Last 30 days: it would have run on X of the Y orders that waited that long", computed from status history.

## Data
- `AutomationRule.afterHours Int?` (migration `20270120100000_automation_rule_waits`), additive. `trigger` is text, so `WAITING` needs no change.
- The change history tracks `afterHours`. Putting back a trigger change keeps the status and the wait that went with it.

## The editor
The editor reads as one flow: numbered steps **1 When → 2 Only if → 3 Then**, joined by a line.
- Changing *When* drops steps that no longer fit it.
- Two new starter rules: *Not confirmed in 4 hours*, *Parcel out 5 days*.

## Tests
- API: `automation-waits.integration.test.ts`, 6 tests:
  - the clock (a repeat row doesn't restart it; coming back does)
  - refusals
  - the sweep acts once, again on return, never for a left order
  - no backfill before save; switched off does nothing
  - preview
  - history put-back
- e2e: `admin-rules.spec.ts`, the waiting-rule case at desktop and mobile. Rows are now scoped to `rule-list`, because the W2 history list also shows rule names.

## Later (owner's call)
- Waiting on things other than order status: a supplier bill due, a production run late at a stage, a return not inspected.
- A step that sends the customer an SMS. That is external communication, so it needs the owner's OK and a template first.
