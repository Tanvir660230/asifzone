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

## Decisions

## Progress

| Wave | Module | What changed | Commit |
|---|---|---|---|
| audit 1-8 | all | see PR #338 | a8005446…0cd92161 |
