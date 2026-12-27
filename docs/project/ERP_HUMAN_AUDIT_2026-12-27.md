# ERP human-use audit (2026-12-27)

Owner's brief (2026-12-27): the ERP has the features, but a person cannot use them easily; today most entries are made
by asking an AI in chat. Make every module usable by hand, advanced enough for every future situation, editable from
one settings place, and able to print its bills and vouchers. Analyse first, plan, then build one module at a time,
showing each module to ChatGPT for the design.

This audit asks one question per task: **can a person finish it alone?** The audit of 2026-12-26
(`ERP_AUDIT_2026-12-26.md`) covered how each page looks on a phone and a laptop; it is not repeated here.

## 0. How it was done, and what was not done

- Branch `feat/erp-human-audit` from `main` (f1e78462), worktree `C:/dev/asifzone-erp-human`. Own Postgres
  (`C:/dev/_data/erp-human-pg`, port 5496, database `erp_human`, migrated and seeded), API 4396, web 3396. Redis is not
  running locally, so queue errors in the API log are expected.
- Tasks were done by hand in the browser at 1440 px with the seeded demo store: record a purchase, look for the
  supplier, add an employee, run a month's pay, try to give a bonus, start the books. Screens are in
  `C:/dev/_data/erp-human-shots/` (not committed).
- Live stores were read only (the staff API client): books opening date, stock costing state, and page opens for 30
  days. Nothing was written to a live store.
- **Not done:** Orders, Products, Customers, Marketing, Reports and most of Money were not walked task by task. Each
  gets its own walk at the start of its turn (§7). Phone width (390 px) was not walked for these tasks.
- The purchase was recorded twice: once before the books and stock costing were started locally ("simple mode", as on
  Tahafi) and once after both were started (as on Asif Zone and Nasihamart).

## 1. The three findings that explain most of the difficulty

1. **The money pages wait for accounting setup before they do anything.** An employee cannot be added until a "pay
   component" exists. A pay run cannot be posted until a "Financial Opening Date" is set; the message says only that.
   Starting the books needs a money account first, on another page. Stock costing is a second, separate switch after
   that. A person who wants to "pay Rahim ৳15,000" meets four setup walls with accounting names.
2. **The same real-world event is split over several pages that do not know each other.** A purchase is "New
   purchase" (stock), a supplier is a separate record that the purchase does not create or pick, the bill is a third
   page, the payment a fourth, and the purchase order path is a fifth. With stock costing off (Tahafi), typing "YG
   Fashion" in New purchase saved the name on the purchase only: Suppliers stayed empty and Supplier dues stayed ৳0.
   With costing on (Asif Zone, Nasihamart; tried locally after switching it on), the same form makes the supplier, a
   goods receipt, a bill and the payment behind the scenes: "Karim Garments" appeared in Suppliers as SUP-0001. But the
   supplier row has only Edit, Hold and Deactivate; the supplier's own page (`/finance/payables/<id>`) is linked only
   from Supplier dues, and only while money is owed.
3. **A saved record is a dead end.** The recorded purchase is a row that cannot be opened, edited, cancelled or
   printed. There is no voucher, no supplier statement, no payment receipt. Only two documents print in the whole
   admin: the order invoice and the payslip.

## 2. Live use (30 days to 2026-12-27, page opens / people)

| Page | Asif Zone | Tahafi | Nasihamart |
|---|---|---|---|
| All orders | 391 / 4 | 444 / 3 | no opens recorded |
| Dashboard | 128 / 5 | 426 / 3 | |
| New order | — | 56 / 3 | |
| Stock | 6 / 2 | 34 / 1 | |
| Profit | 17 / 2 | 29 / 1 | |
| **New purchase** | **0** | **1** | |
| **Goods in** | **1** | **0** | |
| **Suppliers, Supplier bills, Supplier dues** | **0** | **2** (bills) | |
| **Payroll** | **0** | **0** | |
| **Expenses / Spending** | **0** | **1** | |
| Settings (store) | 2 | 4 | |

Buying, suppliers, payroll and expenses are not used by hand on any store. Orders are. The work order in §7 follows
this: the unused money modules first, because that is where the owner cannot work alone.

Live setup state: books are open on all three (Asif Zone 2026-07-01, Tahafi 2026-10-23, Nasihamart 2026-11-07). Stock
costing is on for Asif Zone and Nasihamart and **off for Tahafi**, so Tahafi's New purchase runs in "simple mode":
stock goes up, no bill, no payment, no supplier due. Tahafi buys the most.

## 3. Buying from a supplier

### What a person meets today
| Step | What happened |
|---|---|
| Find the page | Stock & buying › Buying has six tabs: Goods in, Purchases, Purchase orders, Goods receipts, Supplier returns, Landed costs. "Goods in" and "New purchase" both record arrived goods |
| New purchase | One page. Item chips, a size grid, price per piece or line total, "Bought from" (free text), date, "Units on the bill" (required, typed again as a check), "Paid from" (required) |
| Supplier | Free text. No list of known suppliers to pick from, no phone. Empty means "Local market". Costing on: found by name or created. Costing off: kept as text on the purchase |
| Payment | One choice: who paid all of it. No "pay later", no part payment, no advance |
| Review | A second screen repeats the units; "Confirm and record" |
| After saving | The form saves, then moves to the Purchases list (`onClose` in `bought-sheet.tsx`). While that page loaded (about 5 s on the local dev server) the review screen stayed live and showed "This looks like a purchase already recorded" about the purchase it had just saved, with "Confirm and record" still enabled. One purchase was saved. Whether a click in that gap saves a second one was not tested; the gap on a production build was not measured |
| Afterwards | Purchases list shows the row (both modes). It cannot be opened. No edit, no cancel, no print. The API has `GET /stock/purchases/:id`; no page uses it |

Counts for one bill of one product in two sizes: 1 page, 2 screens, 8 fields, 2 buttons. That part is short. The
difficulty is everything around it.

### Situations
| Situation | Today |
|---|---|
| Paid in full on the spot | Yes |
| Bought fully on credit | Not in New purchase. Needs the other path: supplier record, then a supplier bill (5 fields + lines), posted |
| Paid part, rest later | No single place. Bill on one page, payment on the supplier's dues page |
| Advance before the goods | Supplier dues has "Credits and advances", but nothing in the purchase uses it |
| Goods come later | "Ordered" option exists when costing is on and the role allows it; hidden in simple mode |
| Fewer arrived than billed | "Units on the bill" catches a count mismatch; no short-delivery record |
| Faulty goods back | Supplier returns exists (draft → approved → shipped); separate page, needs a supplier record |
| Transport, porter | "Extra costs" on the form, shared over the items. Good |
| Photo of the supplier's bill | No |
| Wrong entry fixed | No edit or cancel on a recorded purchase |
| What do I owe YG Fashion | Supplier dues, only for posted bills; simple-mode purchases never reach it |
| Supplier's price last time | Reorder list carries the last unit price; not shown on the form for a typed supplier |
| Supplier statement to send | No |

### Supplier record
New supplier asks 14 fields, among them Code, Legal name (required), Tax ID, VAT/BIN, payment terms, credit limit and
"Evidence". A small shop needs a name and a phone. There is no supplier page that shows purchases, payments and the
balance together.

## 4. Employees and pay

| Task | What a person meets today |
|---|---|
| Add an employee | Blocked ("Define pay components first"). The component form asks Kind, Amount type, "This is the basic salary" and a cost account from a list of 27 ledger accounts |
| Employee form | Name, designation, department, phone, joined, left, paid to, and a tick per pay component with an amount. No photo, no national ID number, no ID card image, no address, no emergency contact, no documents |
| Where employees live | A tab inside Money & books › Owner, partners, staff › Payroll. There is no employee page |
| Month's salary | Start a pay run (month, pay date) → draft payslips → Post → pay. Post failed with "Set the Financial Opening Date before posting" |
| Bonus for a month | Not offered on the payslip until a "Bonus" pay component is made on another tab. Then: open the run, edit the payslip, "Add a line", amount. Four places |
| Festival bonus for everyone | One payslip at a time |
| Advance or loan to an employee | No model, no screen |
| Attendance, leave | No model, no screen. "Days paid" is typed by hand on the payslip |
| Overtime, commission | Possible only as a hand-typed payslip line |
| Leaving, final settlement | "Left" date prorates the month. Nothing else |
| Payslip | Prints (one of the two documents that do) |

Files: uploads today are public images for the storefront (`modules/uploads/upload.service.ts`, permission
`content.manage`). There is nowhere private to keep an ID card. That must exist before any ID upload.

## 5. Documents

| Document | Today |
|---|---|
| Order invoice | Prints |
| Payslip | Prints |
| Purchase voucher, supplier payment receipt, supplier statement | Missing |
| Expense voucher | Missing |
| Customer statement, money receipt | Missing |
| Salary sheet for the month, advance receipt | Missing |

There is no shared document layout: the two that exist are separate pages under `app/admin/(invoice)/`.

## 6. Settings and what is editable

Settings today: Store & branding, Contact, Orders & delivery, Checkout/tax/rewards, Label names, Delivery zones,
Rules (order automation with history and undo), Payment logos, Integrations, Ads & tracking, SMS, Team, Settings
history, Audit log, Books setup (7 pages), System. A "Find a setting" search exists. This frame is the right base.

Missing from it: anything for buying, suppliers, employees and pay, expenses, documents (logo, footer, numbering,
paper size), lists the owner should own (expense types, leave types, bonus types, designations), custom fields, and
per-store feature switches. Rules known to be fixed in code are listed in the owner's settings map (exchange window 3
and 7 days, exchange reasons, which statuses allow an exchange); each module's turn adds what it finds.

## 7. Roadmap

Each step is one branch from `main`, one reviewable PR, checked at 1440 and 375, with tests. Nothing merges or deploys
without the owner. Before each step: walk that module's tasks by hand, show today's screens and this audit's rows to
ChatGPT, build its design through the design tokens.

| # | Step | Why here |
|---|---|---|
| F1 | Private files and attachments on any record | Needed by employee ID, bill photos, contracts |
| F2 | One document layout (voucher, receipt, statement, payslip, invoice), with store details and numbering | Every later module prints through it |
| F3 | Person picker with create-as-you-type and a duplicate warning (supplier, employee, customer) | Removes the "go and make the record first" wall |
| F4 | Payment block: full, part, later, from an advance; shows what stays owed | Buying, expenses, pay all need it |
| F5 | Open, edit, cancel and history on every saved record | Ends the dead end |
| F6 | Settings centre sections per module, lists, custom fields, document design, feature switches | The owner's "everything editable in one place" |
| 1 | Buying: one "Record purchase" with the four ways to pay, a supplier page (balance, purchases, payments, statement), the order-in-advance branch, and no double entry | Owner's first ask; Tahafi buys weekly and enters it through chat |
| 2 | Employee page and profile: photo, ID number, ID images, documents, contact | Owner's second ask |
| 3 | Pay: salary set on the profile with no accounting words, bonus for a month, festival bonus for all, advance and loan with instalments, overtime and commission, month's pay in one screen, final settlement | Owner's third ask |
| 4 | Attendance and leave feeding the days paid | Owner asked 2026-12-27 |
| 5 | Expenses and money in/out by hand | Unused today (0–1 opens) |
| 6 | Stock, then Orders, Customers, Products, Reports, Marketing | Used daily and working; improved last so nothing in daily use breaks early |

F1–F6 are built as far as step 1 needs them, then widened by each later step, so the first usable result is the
purchase flow and not six weeks of plumbing.

Setup walls (finding 1) are handled inside each step: the page does the setup itself with sensible defaults (a
"Salary" component, a "Cash" account) and says what it did, instead of sending the person to an accounting page.

## 8. Decisions for the owner

1. **Tahafi stock costing is off.** With it off, purchases never create a supplier due. Step 1 can either (a) keep a
   simple supplier balance that works without costing, or (b) switch costing on for Tahafi first. Recommended: (a) now,
   (b) when the owner is ready, because (b) changes how profit is counted from that day.
2. Payroll is switched off on Tahafi. Steps 2–4 ship to all three stores; turning them on per store stays the owner's
   switch.
