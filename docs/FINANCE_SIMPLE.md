# Money made simple (2026-12-17)

Owner brief: "the finance and accounts side is a lot of hassle — make it professional, easy to use, user friendly, the way
professionals do it". This is the plan and the record of what was built. Nothing here changes a figure, a posting rule
or the database: only where things live, what they are called, and how many taps an everyday entry takes.

## What professionals do (research, 2026-12-17)

- **Two views over the same books.** QuickBooks Online has a *Business view* (plain labels, recommended for owners new to
  accounting) and an *Accountant view* (traditional terms, more detail); the functions and data are the same in both.
  FreshBooks keeps the chart of accounts behind an "Advanced accounting" switch. → Our owner pages use plain words; the
  ledger, journals, statements, mapping and reconciliation live together under **Books**, for the accountant.
- **One screen for cash, what is owed and what is due.** Xero's dashboard shows bank balances, money owed to you and
  bills to pay on one screen. → Money's Overview keeps that, and gains a **Bills to pay** page and card.
- **Review and confirm, don't type.** Bank feeds suggest the category and remember it; the owner confirms. → Sales, ads,
  Steadfast payouts and partner shares already post themselves; everyday entries go through one **New** sheet.
- **COD money is its own thing.** Cash a courier has collected but not paid you is not revenue in your hands: track it
  per parcel, its age and the courier's deductions. → **Money coming in** puts the Steadfast check, payouts, courier
  costs and customer payments in one group.

Sources: quickbooks.intuit.com (Switch between Business and Accountant view), freshbooks.com (chart of accounts for
accountants), xero.com / wise.com Xero vs QuickBooks comparisons, mercury.com/blog/ecommerce-bookkeeping,
egrow.com COD payment reconciliation guide.

## The Money menu, before → after

| Before | After |
| --- | --- |
| Overview | **Overview** — month, money you hold, where it is, needs you, *bills to pay* |
| Accounts & cash (My cash, Money accounts, Loans, Bank reconciliation) | **Cash & accounts** (My cash, Money accounts, Loans) — reconciliation moves to Books |
| Payments & refunds + Courier & gateway (two groups) | **Money coming in** — Steadfast check, Payouts, Customer payments, Courier costs, Refunds, Online checkouts, Gateway monitor |
| — (spread over Supplier dues, Payroll, Loans, Prepaid) | **Bills to pay** — suppliers, staff pay, loan instalments, renewals and partner shares on one page, each with Pay |
| Spending + Costs & payroll | **Spending** — All spending, Expenses, Paid in advance |
| Reports › Profit | **Profit** — By order & product, Month by month (moved into Money) |
| Owner & partners + Payroll (two places) | **Owner, partners & staff** — Owner & partners, Payroll |
| Books (first in the middle) | **Books** — last: Month-end, statements, ledger, journals, sales accounting, reconciliation, assets, budgets, records |

Every old address keeps working: the pages did not move, only their place in the menu.

## New: one "New" sheet for every everyday entry

A cost · Pay a supplier · Move money between accounts · Owner put money in · Owner took money out · Pay a partner.
Each opens the same form its own page uses (the same API, the same approval rules) — it is only the short way there.

## Owed to you (2027-01-02)

Bills to pay has two sides: **You owe** (as before) and **Owed to you** (`/admin/finance/bills?view=in`, also behind "Customers still owe" on the Overview).

- **On its way**: what the courier and the gateways still have to pay out, and payments taken by hand that are in no account yet.
- **Customers**: each order not paid in full, longest waiting first, with a call and the order one tap away. "Courier brought less" marks an
  order still waiting for somebody to say why the collection was short.
- **Paid ahead**: paid, not delivered yet. The sale is booked on delivery, so this is an advance. Not counted in the total.
- **You owe customers**: a finished order the customer paid more for than it came to. Not counted in the total.

Every amount is an order's balance in the books' customer account (`owed-to-you.service.ts`, `GET /finance/owed-to-you`, `finance.read`).
Names and phones only for somebody who may see orders. Customers minus the last two lists, plus payments taken by hand, is the Overview's figure.
