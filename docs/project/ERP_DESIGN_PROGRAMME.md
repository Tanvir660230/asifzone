# ERP design programme (started 2026-12-24)

Owner's brief (2026-12-24): get design concepts from ChatGPT; say what is wrong with the UI and how it is today; make
redesign images to show; implement them in the admin; keep the full ERP audit running; work it out together with
ChatGPT; first list every module so the two of us can plan where things belong; ask ChatGPT how each part can be more
advanced and modern; keep going until the whole ERP is done. **Nothing may depend on chat memory: this file is the
state.** Read it first when picking the work up again.

Rules that still apply: admin is light only, calm, Apple-like (docs/DESIGN_SYSTEM.md, tokens in packages/ui-tokens,
primitives in apps/web/components/ui). ChatGPT gives ideas and pictures; they are built through the tokens, never
copied as one-off styles. Shared code ships to Asif Zone, Nasihamart and Tahafi. No merge or deploy without the
owner's go-live word. Never change live prices or book a courier.

## How the loop runs

1. Take today's screens (desktop 1440, phone 390) of one module.
2. Send them to ChatGPT (owner's logged-in account in the Playwright browser) with the module's job and the rules
   above. Ask: what is wrong, how it reads today, how to make it more modern and more useful, and a redesign picture.
3. Weigh the answer against the design system and real use (prod page counts below). Write the decision here.
4. Build it, check desktop and phone, run tests, commit as one wave on `feat/erp-design-programme`.
5. Show the owner the picture and the result; next module.

## Modules (navigation manifest, 2026-12-24)

Usage = admin page opens on Asif Zone, 5 days (AdminPageView). Tahafi uses orders, calls, scans, printing, booking,
stock and settlements most; 11 Tahafi modules are switched off (coupons, flash sales, bundles, banners, SMS campaigns,
purchase orders, fixed assets, budgets, loans, payroll, AI assistant).

| # | Module | Pages | Job | Use |
|---|---|---|---|---|
| 1 | Dashboard | 1 | the day at a glance | high (75) |
| 2 | My work | 1 | tasks assigned to me | low |
| 3 | Orders | 14 + Returns group (6) + order detail, new order, calling mode, print labels, pick list | take, confirm, pack, hand over, follow returns | highest (215 all orders, 44 print labels) |
| 4 | Products | 6 + Catalog setup (11) + add/edit | the catalogue | medium |
| 5 | Stock & buying | Stock, Buying (6), Stock count, Suppliers & bills (3), Production (5), Records (4) | what is on the shelf, what came in, who is owed | medium (Tahafi high) |
| 6 | Customers & inbox | Conversations, Customers + detail, Saved answers, Reviews | talk to and know customers | medium (32 customer detail, 18 inbox) |
| 7 | Marketing & store | Landing pages, Ads, Discounts (3), SMS campaigns, Online store (4) | bring visitors, run the storefront | low-medium |
| 8 | Money & books | Overview, Cash & accounts (3), Money coming in (7), Bills, Spending (3), Profit (2), Owner/partners/staff (2), Books (10) | where the money is, what was earned | medium (15 profit) |
| 9 | Reports | 7 reports + price planner, purchasing reports, AI assistant | understand the business | medium |
| 10 | Settings | Store, payments, delivery zones, rules, SMS, Books setup (7), Team (2), System (2) | configure | low |
| 11 | Shell | sidebar, top bar, section tabs, phone tab bar, search, notifications | getting around | every page |

Full tree: `node` dump of `NAV_NODES` (apps/web/lib/admin/navigation.ts) — 170 nodes, ~150 routes.

## Today's UI, honestly (2026-12-24, after audit waves 1-8)

Good: one calm light system, tokens everywhere, consistent cards and tables, phone tab bar, section tabs, good
empty/error states since waves 6-8, words instead of codes, en-GB dates.

Weak:
- Pages are long stacks of same-weight white cards; little hierarchy telling what needs action now.
- Dashboard and module landings show numbers more than next actions.
- Dense pages (Stock, Money overview, Reports overview) are slow and heavy to render.
- Many small sub-pages (Money & books has 30+); the menu mirrors the database more than the day.
- Phone: header action rows scroll sideways; long forms; some tables still become long card lists.
- Little visual signal of state (colour is used sparingly but status, urgency and progress could read faster).

### First look, screen by screen (Claude, 2026-12-24, screens in scratchpad cur/)

- **Dashboard:** "Needs your attention" is a two-column list of 11 equal rows; urgent (books not started) looks the
  same as routine (orders waiting 47). On a phone the first screen shows 4 rows and no numbers for the day (sales,
  orders today, to pack). Today's work sits below the fold.
- **Orders list:** three rows of filters before the first order (Active/Trash + search, 12 status chips, 8 view
  chips); the status row runs off the right edge ("Retu"). Rows are tall (duplicate tag on its own line). The table is
  good: status pill, courier chip, COD.
- **Stock:** two near-twin primary buttons, "Goods came" (count a delivery in on the phone) and "Received goods"
  (enter a purchase with what was paid) — the words don't say the difference. A long blue go-live notice takes the
  top of the page every day.
- **Money overview:** good hero and quick actions; "Money you hold" and "Where your money is" say the same thing side
  by side; the page is mostly empty space at ৳0.
- **All pages:** white cards on cream, same weight everywhere; the eye has no "start here".

## ChatGPT consultations

(each entry: date, module, what was asked, the answer in short, the picture file, our decision)

### 1 · 2026-12-24 · whole ERP · audit + IA + ideas (full text: erp-design/chatgpt-01-audit.md, chat "Redesign Admin UX")
Sent 10 screens + module list. Answer in short:
- Keep the visual language; fix hierarchy, workflow and phone density. Every screen answers: what is happening, what
  needs attention, what do I do next. One obvious primary action per page.
- Top problems: dashboard mixes urgent and routine (split into Needs action now / Today / Business, max 3-5 urgent,
  each with an action verb); phone order card too tall (keep name+phone, product, total+COD, status + one contextual
  next action; rest behind expand); order detail should put status, value, payment, risk, destination and next action
  above the fold; packing should read as one live 4-stage flow; stock value ৳0 vs "costing not started" confusing;
  money overview should lead with cash position and what is stuck (courier, supplier dues); reports need a narrative
  ("profit fell because…", only when data supports it); staff need a task-first home.
- IA: 7 top areas (Home, Orders, Products & stock, Customers, Money, Growth & reports, Settings); merge Products with
  Stock & buying; merge Marketing with Reports; My work folds into Home; role-based phone tab bar.
- Ideas: next-best-action, live ops counts, risk scoring, one-tap confirmation, smart replenishment, stock movement
  timeline, courier reconciliation assistant, month-end assistant, profit per delivered order for ads, anomaly
  detection, rule builder, command palette, page-aware AI that only suggests.
- Order: Orders → Dashboard → Customers → Stock → Money → Reports → Growth → Settings.

Our check against what exists (don't rebuild what is there): risk scoring, calling mode, command palette (Ctrl K),
camera scanner, courier reconciliation (Steadfast check), month-end, rules, role permissions, and the phone tab bar
Home/Orders/Inbox/Stock/More are BUILT. Real gaps: dashboard tiers + action verbs; phone order card density and one
contextual next action; orders filter area (3 rows); order detail summary above the fold; stock receive wording;
money overview duplicate cards; reports narrative.

### 2 · 2026-12-24 · Orders (phone) · concept image
Picture: `.playwright-mcp/erp-design/concept-01-orders-phone.png` (owner's repo root, not committed). Title, one row
of stage chips, a one-line summary, short cards: name + phone / total + COD, product with thumbnail, risk chip, one
solid contextual action on the right. Built so far: one-line phone summary, solid card action. Still open: select-all
row and the two chip rows on a phone.

### 3 · 2026-12-24 · Dashboard (desktop) · concept image
Picture: `.playwright-mcp/erp-design/concept-02-dashboard-desktop.png`. Greeting; "Needs action now" as up to 4
tinted cards (dot, big number, reason, verb button); "Today" as a 5-step pipeline with the next step marked;
"Business" KPIs (delivered sales, profit, money with Steadfast, supplier dues) + sales line + "Less urgent" list.
Built: lead cards + Less urgent list (ActionCenter, QueueActionCard), pipeline strip (WorkLine layout="strip").
Still open: the Business tier (money with Steadfast, supplier dues beside sales and profit).

### 4 · 2026-12-24 · Order detail (phone) + Stock (desktop) · concept images
Pictures: `concept-03-order-detail-phone.png`, `concept-04-stock-desktop.png`. Order detail: total beside the status
at the top, step names readable on a phone, customer-first summary card, one sticky next action. Stock: plain names
for the two inbound jobs — "Count delivery" (staff count what arrived; stock goes up when the count is confirmed) and
"Record purchase" (owner adds supplier, qty, paid; the cost goes to the books, not stock again) — one linked two-step
flow; the go-live warning becomes a small pill; no ৳0 stock value before costing.
Built (D2): header total, phone step labels; renames across stock, materials, purchases and the action hint; go-live
pill with "Why?"; "Not valued yet" tile, and the summary line no longer repeats it. Still open: customer-first summary
card on order detail; linking Count delivery → Record purchase as one flow.

### 5 · 2026-12-24 · Customers & inbox · critique + customer phone concept
Picture: `concept-05-customer-phone.png`. ChatGPT: the three screens should work as one service flow. List: too many
KPI tiles and chip rows, rows of zeros, "New customer" on nearly everyone, four unlabeled icons a row → lead with search,
phone and useful history; show a status only when it helps decide (New, Repeat, Safe, Review, High return risk).
Customer: lead with delivery trust ("Safe · 24/24 delivered · all couriers"), then Orders, Messages, Notes; "About this
order" is wrong on a customer. Inbox: lead with unread conversations, who, channel and last message.
Built (D3): phone under the name, trust chip beside the tags, New order / Call / WhatsApp + a More menu (COD-risk flag,
Block); phone order: Orders → Courier record → Calls and chats → the rest, Notes first in the side column (one copy of
each card, display:contents columns); "Latest order" instead of "About this order" on a customer; back from any record
goes to its list (a customer's back went to the inbox). D4 built the list: four figures, quiet "New", no eye button, "No orders yet" on cards. Still open: inbox
rows with customer history.

### 6 · 2026-12-24 · Money & books · critique + desktop concept
Picture: `concept-06-money-desktop.png`. ChatGPT: lead with cash position, not profit; one section instead of the two
duplicate totals; Steadfast money apart from cash in hand; supplier dues beside it; "free to spend" with its working;
profit never shrinks on a phone; a books blocker goes first as a slim row; four quick actions, not six.
Built (D5): books blocker as an Alert at the top; "Cash position" (Total you have with Cash · Bank · bKash & Nagad,
Coming from Steadfast / gateways / customers, You owe suppliers / owner / loans, "Left after dues" with its sum shown,
goods in stock and prepaid as one "Also in the business" line); four keys (Add cost, Pay a bill, Move money, Close
month; owner in/out and partner pay stay in New); the month card after them. Root cause of the shrunken phone figure:
tailwind-merge took `text-figure-md` for a colour and `cn()` dropped it beside `text-fg` — `cn` now knows every
token font size (lib/utils.ts TOKEN_FONT_SIZES, guarded by tests/cn-font-sizes.test.ts), which fixes the same silent
drop for ios-body, 2xs, caption and display sizes everywhere. Still open: profit trend line and costs-by-group card.

### 7 · 2026-12-24 · Reports · critique + phone concept
Picture: `concept-07-reports-phone.png`. ChatGPT: lead with a sentence, not a grid; one period control; rename the
duplicate views; ten top tabs → keep Sales, Products, Customers, Marketing, Operations, move Custom into a builder,
the price planner to Products & stock, Purchasing reports to Buying, the AI assistant into the reports as context;
headline KPIs first; targets side by side even on a phone; a "What changed" list.
Built (D6): "This month" view (was Scorecard) opens with one sentence ("December is on course: 18 orders, … net sales
+8% on the same days before"), tinted by the targets/rules; the page range picker hides on that view (its month
stepper is the one period control); "Trends" replaces the second "Overview"; targets sit under the sentence, three
columns at every width, only for the current month; Print is an icon on a phone. Parked with D2 (menu moves, owner
decides): the tab consolidation. Still open: sparklines on the KPI tiles, "What changed".

### 8 · 2026-12-24 · Marketing & store · critique + landing pages phone concept
Picture: `concept-08-landing-pages-phone.png`. ChatGPT: lead each landing page with results (visits, orders,
conversion); name and Live/Draft chip together; the link small and secondary with a copy icon; product and ads below;
Marketing home as a performance overview (spend, visits, orders, revenue, cost per order); one shared period.
Built (D7): new `GET /api/landing-pages/stats?days=` (promotions.manage; visits = sessions that opened /lp/<slug>, an
ad's ?fbclid=… counting as the same page; orders = orders whose session's first landing page was this one; 1-90 days,
7 by default; integration test landing-page-stats.integration.test.ts). Landing pages list: a period select, Visits ·
Orders · Converted strip, a results column ("1,240 visits · 41 orders · 3.3%", "Not live yet" for drafts), copy link
as an icon; phone cards carry name + status, link, results, product · ads. Still open: Marketing performance home.
Note: authorization test P0-04 fails on this demo DB on the base branch too (not this change).

### 9 · 2026-12-24 · Settings · critique + Orders & delivery phone concept
Picture: `concept-09-settings-phone.png`. ChatGPT: chips under the title that jump to each card; cards keep their own save;
paired fields on one row; a hint must speak for the option chosen; Integrations ordered needs attention → connected →
not set up. Built (D8): SectionJump chips on panes with 3+ cards (sticky under the top bar, the card in view marked);
"What you offer" as a Returns / Exchange only choice with a hint for the chosen option (the old hint always described
Exchange only); dispatch time as one "1 – 2 business days" row; Integrations sorted per group with an "8 connected ·
16 not set up" line. Not taken: one shared save bar for the whole pane (each card saving on its own is clearer here).

### 10 · 2026-12-24 · Products · critique + phone list concept
Picture: `concept-10-products-phone.png`. ChatGPT: a true one-column list on phones (48px photo, name, type and variants,
price, stock with a coloured word); status kept off the photo; the missing item named instead of a bare percent; one
row of filter chips, sort and layout tucked away. Built (D9): on a phone the List layout (the default) is now a compact
list, about seven rows on screen: checkbox, photo, name, "type · N variants", price, a stock line with a dot ("6 in
stock", "Low · 5", "Out"); unpublished rows add the status tag and "Missing: images +2". The photo grid stays on the
Grid button. Not yet: folding the sort/layout row into one menu (shared ListPage toolbar).

#### Open items closed (D13-D14, 2026-12-24)
- Money: profit trend built (six months, owner-home `trend`). Costs by group were already on the month card.
- Reports: "What changed" list and a delivered-sales line on Net sales built. A line on every tile was not added: the
  only daily series that matches a tile is delivered sales; the others would show a different count than the tile.
- Marketing performance home: not a new page. Ads already shows spend, orders and sales from ads (now with cost per
  order) and Landing pages shows visits, orders and conversion per page.
- Phone Orders, two chip rows: kept. Status is a multi-select filter and Views are work queues with an amber dot;
  folding either into a menu puts daily work one more tap away (owner: daily tabs one tap away).
- ListPage sort/layout: kept as two icon buttons; a menu would add a tap for no room saved.
- Left for the owner: menu/tab consolidation (the Reports tabs, module merges).

## Decisions and open items after D12 (2026-12-24)
- Dashboard "Business" tier: not built as a new block. Profit (ProfitGlance), the Steadfast balance (health cards) and
  what is owed (Money overview, D5) already exist; a fourth copy would repeat them.
- Still open, additive: profit trend line and costs-by-group card (Money); sparklines and a "What changed" list on
  Reports KPIs; Marketing performance home (spend · visits · orders · cost per order); the two chip rows on the phone
  Orders list; folding sort/layout into one menu in the shared ListPage toolbar.
- For the owner: menu/tab consolidation (the Reports tabs, module merges).
- Phone back arrow rule changed in D12 (tab pages have none): e2e/admin-mobile-shell.spec.ts 6/6 and admin-section-bar.spec.ts 4/4 passed against the audit servers (2026-12-24).

## Decisions

- D1 (2026-12-24): follow ChatGPT's order — Orders first, then Dashboard. Visual language stays (it matches the
  design system); changes go through tokens.
- D2: module merges (Products+Stock, Marketing+Reports, My work into Home) are a big menu change two weeks after the
  ERP v2 menu; parked until Orders and Dashboard are done, then decided with the owner.

## Progress

| Wave | Module | What changed | Commit |
|---|---|---|---|
| audit 1-8 | all | see PR #338 | a8005446…0cd92161 |
| D1 | Dashboard + Orders | lead action cards with verbs, Less urgent list, pipeline strip; orders phone summary one line, solid card action | 37040eee |
| D2 | Order detail + Stock | header total, phone step names; Count delivery / Record purchase names; go-live pill; Not valued yet | d03a9967 |
| D3 | Customer page | trust chip, three actions + More, phone order Orders → Courier → chats, Latest order wording, back to the list | cbf64620 |
| D4 | Customers list | 6 figures → 4, New as quiet text, no separate view icon, No orders yet on cards; module back reads as its landing page | 469ca190 |
| D5 | Money overview | books blocker first, one Cash position section, Left after dues, four keys; cn keeps token font sizes | c22dfd37 |
| D6 | Reports overview | one-sentence lead, one period control, Trends name, compact targets under the sentence | 53f6f77d |
| D7 | Landing pages | per-page visits/orders endpoint + results column, summary strip, period, compact phone cards | 2be5b2a5 |
| D8 | Settings | jump chips, policy choice with a matching hint, dispatch on one row, integrations ordered | 0daa7426 |
| D9 | Products | phone list layout: compact rows with price, stock line, missing item | 7a6f10d3 |
| D10 | Inbox | conversation header shows the number's orders (delivered / returned / cancelled / open), Steadfast record and its open order, from the call-card lookup | 8010f10b |
| D11 | Orders (phone) | select-all row shows only once an order is picked (consultation 2 open item); two chip rows still open | df44afd7 |
| D12 | Marketing (phone) | SMS campaign and coupon cards as two quiet lines under the name; no back arrow on a page the section bar shows as a tab (Discounts, SMS campaigns, Coupons); Settings keeps its back | 405fd2d0 |
| D13 | Money + Reports | owner-home API carries six months of sales and profit (test); Money month card shows profit bars for six months; Reports scorecard gets a delivered-sales line on Net sales and a What changed list | d4c6f164 |
| D14 | Ads | ad cost per order beside spend, orders and sales from ads | 3f242d89 |
| P1 | Orders (phone, tablet) | consultation 11: title in the top bar, one filter row, four-line cards (four on a first screen); on a tablet the order opens beside the list (`ListDetail`) | bb0d107d |
| P2 | Customers, Calls, Packing, Home (phone, tablet) | customers and callers open beside the list on a tablet; one-row callers with a handset button; packing steps with the next one marked and carrying the only black button; urgent Home items as rows on a phone | this branch |
| P3 | Products, Order history, all list pages | products in columns on a tablet, one toolbar row on a phone; history uses `ListDetail`; a list page with no action shows its title in the top bar on phones | this branch |

## Consultation 11 (2026-12-26): phones and tablets

Asked for phone and tablet concepts only (the earlier ones were laptop screens). Advice taken: compact rows on Home, one filter row and short order cards, list beside the record at about 40/60 on a tablet, packing as numbered steps with the next one dominant, the page action beside the search.

Still open: Stock with the search first and smaller figures (waits for PR #348, which changes the same files), Settings (waits for PR #349), two-column forms on tablets.

## Human-use track (started 2026-12-27)

Owner's brief and the audit: `ERP_HUMAN_AUDIT_2026-12-27.md` (read it first; its §7 is the work order). Worktree
`C:/dev/asifzone-erp-human`, own Postgres on 5496 (`erp_human`, books and stock costing started), API 4396, web 3396.
Owner's answers 2026-12-27: admin stays in English with plain words; suppliers are paid four ways (full, part, all on
credit, advance); employees need advance/loan, attendance and leave, overtime/commission, contracts and papers; every
setting in one place, editable.

### Consultation 12 (2026-12-27): Buying from a supplier (chat "Buying Module Redesign Specification")

Sent six laptop screens (New purchase, its review, Purchases, Suppliers, New supplier, Supplier dues; demo data) with
the audit's findings and the situations to cover. Asked for a concrete spec, not a picture. The answer in short:

- Keep four records apart inside (purchase, goods received, payment, supplier advance); show them as one job.
- **Record purchase, one page:** Supplier (search by name or phone, recent first, each with "Still to pay"; "Create
  <name>" with name and optional phone; warn on the same phone or a similar name) → "What did you buy?" (last cost
  shown, a note when the cost changed) → Extra costs → date, bill number, "Have the goods arrived?" (All arrived /
  Some still coming / Not arrived yet) → supplier bill photo → summary → payment → More options.
- **Payment block, one component:** "How are you paying?" Paid in full / Paid part now / Pay later / Paid an advance,
  with a live Purchase total, Paid now, Still to pay. An existing advance is offered as "Use ৳… from advance". Paying
  more than is owed never silently becomes a credit.
- **After saving:** a success screen that stays (number, supplier, received, paid, still to pay; View purchase, Print
  voucher, Print receipt, Share, Record another). Not a toast and a list.
- **Purchase page:** header with Edit, Print, More; four figures (total, paid, still to pay, received x / y); items
  with billed and received; payments with Add payment; Receive remaining goods; Return goods; bill photo; history.
  Cancel asks a reason and says what it will undo.
- **Supplier page:** name, phone, Buy / Pay / Statement; Total bought, Total paid, Still to pay; tabs Overview,
  Purchases, Payments, Returns & credits. New supplier = name (+ phone); the other 12 fields under More details.
- **Navigation:** three places instead of six tabs: Buy (record, purchases), Coming (orders, expected goods),
  Suppliers. Goods receipts, returns and landed costs move onto the purchase.
- **Phone:** one column, the four payment choices as full-width rows, colour × size grid scrolls inside its card,
  sticky bar with the total and Review purchase.
- **Voucher:** A4 and 80/58 mm from one record; the number never changes on a reprint.
- Also raised: supplier opening balance and advance, price history, one payment over several purchases, statement
  for WhatsApp, drafts, warnings that do not block.

Our check against what exists (do not rebuild): duplicate warning, draft kept on the device, colour × size grid,
extra costs shared by value or quantity, purchase units (litre, bundle), "No, ordered" branch, supplier found or made
by name, receipt + bill + payment behind one form, supplier returns, supplier dues with credits and advances, one
payment over several bills (`SupplierAllocation`) are BUILT. Real gaps, in build order:

1. Supplier picker on the form (search, pick, create with a name) in place of free text.
2. Payment block with the four ways; today the form requires full payment.
3. A page for one purchase (the API `GET /stock/purchases/:id` has no page), reached from the list and from the
   success screen; then Add payment, bill photo, print.
4. Success screen that stays.
5. Supplier page reachable from the Suppliers list at any balance, with Buy / Pay / Statement; short New supplier.
6. Purchase voucher and payment receipt on a shared document layout.
7. Navigation to three places (owner approval, as every menu change).
Not taken: "Payment method" beside "Paid from" (the money account already says cash, bKash or bank); warehouse; tax
and discount under More options stay where the form has them today.


### Step 1 (Buying): what is built (2026-12-27, branch `feat/erp-human-audit`)

| Gap | State | Where |
|---|---|---|
| 1 Supplier picker | Done: search by name or phone, "Still to pay" per supplier, add with a name and optional phone, the same name is never a second record | `components/admin/people/supplier-picker.tsx`, used by the purchase form |
| 2 Four ways to pay | Done: Paid in full / Paid part / Pay later, and "Use the advance you gave" when the supplier holds one; live Purchase total, Paid today, Still to pay | `bought-sheet.tsx`; API `supplierId`, `paidNow`, `fromAdvance` on `POST /stock/purchases` |
| 3 Purchase page | Done: figures, items, payment, supplier, papers; Add payment opens with this bill ticked | `/admin/stock/purchases/[id]` (by purchase id or goods receipt id) |
| 4 Success that stays | Done: a new purchase lands on its page with what happened and the next actions; the form takes no second Confirm once recorded | same page with `?saved=1` |
| 5 Supplier page | Done: the Suppliers list opens it; Buy / Pay / Statement; New supplier asks for a name, phone and address, the rest under More details | `finance/suppliers`, `finance/payables/[supplierId]` |
| 6 Papers | Done: purchase voucher and supplier statement, A4 / 80 mm / 58 mm, on one shared frame | `components/admin/documents/document.tsx`, `(invoice)/stock/purchases/[id]/voucher`, `(invoice)/finance/payables/[supplierId]/statement` |
| 7 Navigation to three places | Not started: owner approval | |

Left for later in this step: supplier bill photo (needs foundation F1, private files), a payment receipt for one
payment, Edit / Cancel a purchase from its page, "Some still coming" (part received), totals and tabs on the supplier
page, the picker on the purchase-order form. The supplier block still sits under the items on the form; the spec puts
it first.

Stores with stock costing off (Tahafi today): the form takes the supplier and the way it is paid and keeps them with
the purchase; nothing is posted to the supplier's account and "from an advance" is refused. That stays the owner's
decision (audit §8).

Checked: API purchase tests 25/25 and the stock and payables suites 341/341; web lint, type-check and 496 unit tests;
by hand in the browser at 1440 and 375 with demo data: part paid, pay later then Add payment, advance + cash, voucher
and statement on each paper size. Not run: the Playwright e2e suite (`admin-finance-purchasing.spec.ts` was edited
for the shorter supplier form, `admin-stock-hub.spec.ts` covers the quick sheet). On the local machine the ledger
worker was not running, so the statement was checked for layout only: bills show there once their entries are posted.

### Consultation 13 (2026-12-27): Staff, pay, bonus, advance, attendance (chat "Payroll build spec")

Sent four screens (Employees list, Add employee, a pay run on laptop and phone; demo data) with the audit's findings.
The answer in short:

- **Staff** is its own place in the sidebar (Staff list, Attendance, Leave, Payroll); the journals stay in Money.
- **Staff list:** search by name, phone or number; All / Active / On leave / Left; the row opens the employee page.
- **Employee page:** Profile (photo, name, number, designation, phone, address) · Personal (NID number, NID front and
  back, emergency contact) · Employment (dates, contract, other papers) · Salary · Attendance · Payments (pay, bonus,
  advance, loan, deductions) · Documents (private, by permission, reads logged).
- **Add employee:** name, joining date, basic monthly salary; never disabled — the basic salary component is made when
  the store has none; then the employee page opens.
- **Give bonus:** one person or everyone, type, amount, pay month, note; it is a separate line in that month's pay
  and never changes the monthly salary. **Advance / loan:** amount, date, one-time or instalments, first month; the
  balance and schedule show on the page and the deduction enters each month's pay; capped at what is payable, the
  rest carried forward. **Deduct:** reason, amount, month, once or every month.
- **Month pay:** start → review all → open one payslip → confirm totals → post → pay from an account → payslips.
  Books not open: say so before posting, keep the draft, lead to the set-up and back.
- **Attendance:** one phone screen per day, one tap per person (Present / Absent / Leave), Mark all present, saved as
  it is tapped. Leave: paid or unpaid, dates, reason; unpaid leave lowers pay by the store's rule.
- **Rule:** one-time adjustments, loans and attendance are their own records, not edited payslip lines, so an old
  month never changes when today's salary does.

Build order taken: (1) employee page, profile fields, private papers, salary-first adding; (2) bonus, advance / loan,
deduction as their own records feeding the pay run; (3) attendance and leave; (4) overtime and commission. The move to
a Staff entry in the sidebar is a menu change and waits for the owner.

#### Staff step (1): what is built (2026-12-28, branch `feat/erp-human-employees`)

- **Server:** profile fields on `Employee` (national ID number, address, emergency contact, photo), `PrivateFile`
  with its bytes in the database (never a public upload), upload / read / remove routes behind `finance.sensitive`,
  reads logged in the audit log. Six tests pass (`employee-profile.integration.test.ts`).
- **Add employee** is never blocked: name, joining day, salary each month (designation and phone optional). The server
  makes the "Basic salary" pay line when the store has none. Saving opens the employee's page.
- **Employee page** `/admin/finance/payroll/employees/[id]`: personal details, a "still to add" note, photo and ID
  card front / back (one of each, Replace, Remove; a phone offers the camera), contract and other papers (photo or
  PDF, 8 MB), pay each month. Edit details changes the profile and the basic salary.
- **Private files in the browser:** fetched with the session and shown from an object URL
  (`components/admin/documents/private-file.tsx`); they are not in the console's saved cache.
- **List:** the name opens the page; "Edit pay" keeps the full pay-lines form. `?view=employees` opens the list.
- Checked by hand at 1440 and 375 with demo data: add, edit, upload three pictures and a PDF, remove; a file and an
  employee both answer 401 without a login. Web and API type-check, lint and the architecture tests pass. The
  Playwright spec `admin-finance-back-office.spec.ts` is updated for the new form but **not run**.
- Not yet: search and filters on the list, a Staff entry in the sidebar (owner's decision), steps (2) to (4).

#### Staff step (2), first half: bonus and one-time deduction (2026-12-28, branch `feat/erp-human-pay-adjust`)

- **Record:** `PayAdjustment` — one employee, one month, BONUS or DEDUCTION, amount, note. Cancelled, never deleted.
  Its state is read from that month's pay run: waiting, on the draft payslip, paid with salary, cancelled.
- **Into the payslip by itself:** starting the month's pay run adds it on the line of its pay component ("Bonus",
  "Other deduction" — made the first time, like "Basic salary"). Given while the month is a draft, the draft payslip
  takes it at once; changing the days paid keeps it. The employee's monthly salary is never touched.
- **Refused:** a month whose pay is posted (give and cancel), a deduction larger than the pay, someone not working
  that month.
- **Bonus for everyone** (Payroll › Employees): one record per person who works that month and has pay set.
- **Screens:** "Bonus and deductions" on the employee page with Give bonus / Deduct / Cancel.
- Checks: `pay-adjustments.integration.test.ts` 9 pass; the permission matrix (20) with the new routes in
  `admin-routes.snapshot.txt`; employee profile and payables suites pass; web and API type-check; by hand at 1440
  and 375.
- Not yet: a deduction that repeats every month, the payslip print showing the note.

#### Staff step (2), second half: advance and loan (2026-12-28, branch `feat/erp-human-advances`)

- **Give advance** on the employee page: amount, date, the money account it is paid from, taken back from one
  month's pay or a little every month, the first month, a note.
- **Money:** one money movement (Dr 1520 Employee advances / Cr the account), through the same treasury request as
  every other payment — approval thresholds and the account's balance apply. 1520 is made from the chart template
  when the business lacks it.
- **Taking it back:** starting a month's pay run adds an "Advance repayment" deduction (made the first time; it
  credits 1520) for the instalments due, never more than the pay left that month — the rest waits for the next
  month. `AdvanceRecovery` rows say which advance each payslip pays down.
- **What is owed** = given − what posted pay runs took back. A draft's part is shown as "on a draft payslip";
  deleting the draft frees it; a reversed run counts for nothing.
- **By hand:** the repayment line of a draft payslip can be raised (pay it off early) but not above what is owed.
  An advance kept the old way (a plain withdrawal against 1520 and a standing deduction) keeps working untouched.
- Checks: `pay-advances.integration.test.ts` 6 pass (the 1520 balance in the books is checked at every step);
  payables (26), adjustments (9), permission matrix (20), treasury and employee-profile suites pass; type-check and
  lint clean; by hand at 1440 and 375.
- Not yet (advance): giving an advance while that month is already a draft does not change the draft (change the days paid or
  restart the draft to take it in); cancelling an advance (reverse its money movement in Cash & accounts); an
  employee who leaves while still owing.

#### Staff step (3): attendance and leave (2026-12-28, branch `feat/erp-human-attendance`)

- **Page** `/admin/finance/payroll/attendance` (opened from Payroll › Employees › Attendance; a menu place of its own
  waits for the owner): one day, everyone who works that day, one tap each — Present / Absent / Leave / Unpaid — saved
  as it is tapped; "Mark all present" marks whoever is not marked yet; the day before / after; the month so far per
  person.
- **Rule, changed on the same page** (`PayrollRule`): "An unpaid leave day is not paid" (on by default) and "An
  absent day is not paid" (off by default). Read when a month's pay run is started: days paid = days employed − days
  not paid.
- A day to come, someone who doesn't work that day, and a month whose pay is posted are refused.
- Checks: `attendance.integration.test.ts` 6 pass; adjustments, advances, payables, permission matrix and employee
  profile suites pass (67); type-check and lint clean; by hand at 1440 and 375.
- Not yet: marks changed after a month's draft exists do not change the draft (delete and restart the draft, or set
  the days paid by hand); leave as a request with dates and a reason; a leave balance; holidays and weekly days off;
  a permission of its own so a manager without payroll access can mark attendance.
