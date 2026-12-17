# ERP redesign blueprint — 2026-12-17

Owner's ask: redesign the whole ERP so it looks calm and well arranged, make the architecture professional, add what is
missing, and make every function smarter. Research first.

## 1. Evidence

### How the ERP is used (nginx, all 3 stores, 14 days)

- 110 admin pages in the menu. The top 25 carry almost all the work: Orders, one order, invoice, a customer, Incomplete,
  Conversations, Ready to book, Order history, Stock, Today's work, Dispatch scan, After delivery, Calls, Part
  deliveries, Collected less, Returns history, Discounts, Online store, Reports, Exchanges, Settings, Product labels,
  Books.
- **16 pages were opened 0–3 times in 14 days:** production runs, recipes, materials, landed costs, supplier returns,
  goods receipts, purchase order detail, loans, bank reconciliation, stock check, needs attention, product family
  detail. They are real accounting / factory tools, but they crowd the menu for everyone else.
- Tahafi: computer 89% of active minutes, phone 11% (scan, count, quick look). See docs/ERP_UI_AUDIT_2026-12-17.md.

### What professional systems do (research)

- **Shopify admin (new look, Sept 2026):** search, notifications and store picker in a collapsible side bar; the AI
  assistant is a layer on every screen, not a separate page; breadcrumbs and smart back buttons keep your place.
  Merchant complaint worth avoiding: a home page of promo cards that buries the real numbers.
  ([changelog](https://changelog.shopify.com/posts/see-the-shopify-admin-s-new-look),
  [blog](https://www.shopify.com/blog/admin-new-look),
  [community](https://community.shopify.com/t/what-s-up-with-the-admin-hime-page/632251))
- **Microsoft Dynamics / Acumatica:** role-based workspaces — each role opens on its own work and KPIs, the rest is
  filtered away; menus follow the real workflow.
  ([Dynamics guidance](https://learn.microsoft.com/en-ca/dynamics365/guidance/techtalks/implement-optimize-experience),
  [Acumatica](https://www.acumatica.com/resources/5-erp-usability-factors-that-fuel-profitability/))
- **Odoo 18–20:** "activities" — a follow-up with a due date and owner on any record (order, customer, supplier),
  one "My activities" list, reschedule to today / tomorrow / next week, assign to a role, not only a person.
  ([18.3 notes](https://www.odoo.com/odoo-18-3-release-notes), [20 notes](https://www.odoo.com/odoo-20-release-notes))
- **Bangladesh order tools (Storea, GridCommerce, Vendzoo, SKM Automate):** all book with several couriers (Steadfast,
  Pathao, RedX, Carrybee, Paperfly) from the order and check the phone against every courier's history before booking;
  blacklist and duplicate protection; COD payout matched back to the order.
  ([Storea](https://storea.io/), [GridCommerce](https://gridcommerce.net/),
  [Vendzoo](http://www.vendzoo.com/resources/facebook-commerce-bangladesh), [SKM](https://skmautomate.com/))

### What we have vs. what is missing (checked in code)

| Area | We have | Missing |
|---|---|---|
| Courier | Steadfast booking, score, sync, payouts, returns | Pathao / RedX / Carrybee booking; a fraud score across all couriers |
| Follow-ups | Call outcomes, call-backs, scheduled orders | One "My work" list of tasks with owner + due date on any order / customer / supplier |
| Automation | Fixed rules in code (risk, holds, SMS) | Owner-made rules: "when X, do Y" (assign, hold, tag, SMS) without a developer |
| AI | AI assistant page, inbox AI replies | AI on every screen (Ctrl+K "ask"), daily summary of what needs you |
| Home | Needs-attention list, tabs | A home per role (owner / caller / packer / accounts) |
| Menu | 110 pages, flat daily tabs | Rarely used accounting & factory pages kept but folded away |
| Design | Tokens, primitives, recipes | One page-template set applied everywhere (List, Record, Form, Board, Report) — today pages are hand-built and differ |

## 2. Architecture (target)

1. **Five page templates, nothing hand-built.** `ListPage` (exists), `RecordPage` (order / customer / supplier /
   product: header + main + side column, 1440px), `FormPage` (720–880px), `BoardPage` (packing, scheduled, buy list),
   `ReportPage` (period picker + KPI row + chart + table). Every route uses one; spacing, headers, actions and empty /
   loading / error states come from the template.
2. **Role homes.** Same Home URL; what it shows depends on the role: owner = money + problems; order staff = calls,
   incomplete, to book; packer = tonight's packing + scan; accounts = bills, payouts, month-end.
3. **Menu by use, not by department.** Daily pages one tap away (owner rule). Pages unused for 30 days on a store fold
   under "More tools" in their group (still searchable, still linked); nothing is deleted, no URL changes.
4. **One work queue.** Tasks + call-backs + scheduled orders + supplier dues due today in one "My work" list, with the
   bell showing only what is yours.
5. **Courier layer.** The provider registry already abstracts Steadfast; add Pathao, RedX, Carrybee as providers;
   booking picks per order (zone, price, success rate), the risk check reads all of them.
6. **Rules engine.** Small, safe "when / if / then" rules stored per store, run from the existing outbox; every run
   logged; never books a courier and never changes prices (owner rules).

## 3. Waves (each wave = one PR, checked at 390 / 820 / 1366 / 1920, e2e, then go-live on the owner's word)

| Wave | What | Why first |
|---|---|---|
| 1 | Page templates + apply to the top 25 pages (orders, order, customer, stock, calls, incomplete, home, reports) | Most minutes are spent here |
| 2 | Role homes + "More tools" folding of unused pages | Less noise for every person, every day |
| 3 | My work: tasks / follow-ups on any record, due today, assign to a person or role | Odoo-style activities; fixes "who calls back whom" |
| 4 | Multi-courier: Pathao + RedX (+ Carrybee) booking and an all-courier fraud score | Every Bangladesh competitor has it |
| 5 | Rules engine (assign, hold, tag, SMS) with log | Removes repetitive clicks |
| 6 | AI layer: ask from Ctrl+K on any page, morning "needs you" summary | Shopify-style assistant |
| 7 | Remaining 85 pages onto templates (finance, settings, factory) | Consistency everywhere |

### Wave 3 as built (My work)

- **Data:** `WorkTask` (migration `20270110100000_work_tasks`, additive): title, note, due time, a person *or* a role (or
  anyone), an optional record (order / customer / supplier) with its label, done time and who finished it.
- **API** `/api/tasks` (apps/api/src/modules/tasks): list mine / everyone's (owner + manager only) / one record's, create
  (`when`: today, tomorrow, next week = end of that store day), edit, done, reopen, delete (creator or owner),
  `due-count` for the menu badge, `people` for the "whose task" picker.
- **Admin:** *My work* beside Dashboard (badge = yours due today or late, `g w`), Late / Today / Coming up, one-tap done
  with Undo, move to today / tomorrow / next week, Done recently folded. A *Follow-ups* card on every order and customer
  adds a task tied to that record; in My work it links back.
- Not yet folded in: call-backs, scheduled orders and supplier dues still live on their own pages (next step of the
  "one work queue" idea, after role homes).

### Wave 2 as built (fold + Home)

- Seven pages opened a handful of times a fortnight carry `rare: true` in the menu manifest: Goods receipts, Supplier
  returns, Landed costs (Buying), Loans, Bank reconciliation (Cash & accounts), Stock check (Records), Needs attention
  (Books). Their group's tab row shows them under **More tools**; the page you are on keeps its tab. Same URLs, still in
  search. A static mark rather than live usage counting — the list is re-checked from nginx logs at each audit.
- Home: a one-line "N follow-ups are due today or late → My work", only when something is due. The per-person views
  (Everything / Calls / Packing / Money) were already there (ERP v2 wave 3) and are unchanged.
- Not built: a separate packer role (needs a new role and permission set — owner to confirm who packs).

## 4. Owner decisions needed

1. Which couriers to add first: Pathao, RedX, Carrybee? (Each needs the store's merchant API keys.)
2. Roles: owner, order staff, packer, accounts — are these the people you have?
3. Fold pages unused for 30 days under "More tools"? (Nothing deleted.)
4. Go-live per wave (recommended) or all at once at the end?
