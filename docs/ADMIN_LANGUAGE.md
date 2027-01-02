# The admin in Bangla

Each person picks the language of their own Store Console: the round button with their initials, top right, then **English** or **বাংলা**.
It follows them to every device. Nobody else's console changes, and neither do the shop, papers, SMS or anything a customer sees.

In Bangla now: the menu and tabs, search, order, payment and courier statuses, what an order needs (its warning tag), the buttons, labels and column names most pages share, Home,
the Orders list, one order and New order; Calls and calling mode, Incomplete orders, Today, Packing, Courier, Dispatch scan, Returns in, Returns history,
Return requests, Exchanges, Part deliveries, Collected less, Order history, the Customers list and My work; the Inbox, Saved answers, Stock, counting, goods in, purchases, what orders used and
the Products list, one product, product families, grouping colours, product and parcel label printing (the screens, never what is printed on a label or what the customer preview shows); Money: its home, profit, expenses, spending, accounts, My cash, bills, Steadfast, payouts, payroll, attendance and ads; Settings: the list and its search, every store page, Rules and Delivery zones (the sample paper stays as it prints); Reports: every page, and the courier record of a phone number; the phone panel and a number's history; what every order action asks and answers; Reviews, Return requests, Saved answers and Tasks; Coupons, Campaigns, Bundles, Flash sales; the online payment pages, refunds and payment logos; SMS notifications; Team with its roles and what each may do; Landing pages and their editor, the homepage editor, Catalog setup (types, templates, fields, guides, materials, SKUs, search words, courier notes) and Variant options, Production (its home, recipes, materials, tailors and factories, runs from plan to closing, made-to-order lines), product import and export by file (its column names and the messages about one line of the file stay in English), the Audit log, Storage, System health, the buying pages (suppliers, purchase orders, goods received, supplier bills and returns, landed costs, product costs, packaging, courier rates), Bills to pay, Financial statements, Stock check, the accountant's pages (journals, ledger, account mapping, books health check, reconciliation, budgets, loans, fixed assets, prepaid costs, tax codes, purchasing reports, missing costs, activity log, month end; the activity log can be searched in either language), the owner's summary, partners, opening balances, opening stock value, one employee, one purchase, a parcel's courier cost, stock levels and stock history, price approvals, a customer's page, an order's history, the phone menu, two-step sign-in, saved views, own tags and own fields, the AI assistant, Integrations (the other company's own names for a key, an id or a menu path stay as its panel writes them), Banners, Categories, Social links, Redirects, and what an image box says about a picture's size. Everything else stays in English until its words are added. Names and anything a person typed stay as written, and so do sample texts that show what shoppers will see (`placeholderAsIs` on `Input`). Numbers, money, dates and names
(Steadfast, SKU, COD) stay as they are.

## How it works

- `AdminUser.language` ("bn", or null for English), saved with `PUT /api/v1/admin/language` (own account only) and read with `/api/auth/me`,
  so the server already writes the page in the right language.
- `apps/web/lib/admin/bn.ts` is the list: the English words as the code has them → Bangla.
- `apps/web/lib/admin/bangla-words.ts` fetches that list only for a person who reads Bangla, so it costs everybody else nothing. Never import `bn.ts` from a page or component.
- `components/ui/ui-text.tsx`: `<UiText>` shows a phrase in the reader's language; `useUiWords()` gives `t("…")` for placeholders and text built
  in code. Button, Label, Input and Textarea hints, FilterChip, TableHeaderCell, data tables, search boxes, PageHeader, Field, Modal, menus, tabs, empty states and messages use it already.
- The shop's own pages never set a language, so nothing changes there.

## Adding words

1. Add the phrase to `bn.ts`, written exactly as in the code. A straight apostrophe (') stands for both kinds.
2. If it is inside one of the shared parts, that is all. Plain text in a page needs `<UiText>` around it.
3. A sentence with a number, money or a date in it goes in the list with `{n}` in its place: `"{n} on orders": "অর্ডারে {n}টা"` covers "5 on orders".
   More than one: `{n}`, `{n2}`, `{n3}` in the order they stand in English; the Bangla may use them in any order. English "1 item" and "3 items" are two
   entries. An exact phrase wins over a pattern ("Nothing sold in 30 days").
   A month counts as a figure too ("January so far" is `{n} so far`), and so does a currency sign alone in brackets: "Delivery fee (৳)" is `Delivery fee ({n})`.
4. Facts joined with " · " or " › " are looked up one by one, so each needs its own entry, not the whole line.
5. A bold figure or a link inside a sentence is `{a}`, the next `{b}`: `<UiText>from <b>৳500</b> in sales</UiText>` is `"from {a} in sales"`.
   Wrap the whole sentence, not its pieces.
6. One English word can mean two things: "Duplicate" on a menu is "make a copy", on an order it is "maybe twice". The list has one entry for both, so give
   one of them its own words in the code (the order tag says "Duplicate?"), and look where a short word is already used before adding it.
7. A sentence with a name in it isn't translated in pieces. Use a pattern: `t("All of {page}").replace("{page}", …)`.
8. A value put together in code (a setting in the history, a rule's steps) takes `t` and translates its fixed words only, so a name someone typed stays
   as it is: `formatSettingValue(field, value, t)`. Don't put the finished text through `<UiText>`.
9. A sentence the server writes with a name in it (the daily brief, why a phone number is risky) goes through `apps/web/lib/admin/sentence-words.ts`:
   it translates the fixed parts and leaves the name. A sentence written in the web app uses `fill(t("{order} moved to {status}"), { order, status })` (`lib/ui-words.ts`). Its test holds the sentences exactly as the server writes them, so change both together.

Write the way the shop talks: অর্ডার, কুরিয়ার, স্টক; আপনি, not তুমি. `bn.test.ts` fails when a menu entry or a status has no Bangla, and when the
list has a phrase the code no longer says.

Text that customers or staff typed is never translated, unless it is exactly the same as a phrase in the list and shown by one of the shared parts
(a product named just "Packed").
