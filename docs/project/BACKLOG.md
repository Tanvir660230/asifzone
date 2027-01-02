# Backlog: an admin each store can shape for itself

Written 2027-01-02 at the owner's request: make the system much more customisable and easier to use, and research each
piece before building it. Take the first item marked **Next**. One item is one branch and one PR.

## What the research says

- **Good defaults come first.** Nielsen Norman Group: many people never change a setting, so the screen must already be
  right without it, and "make it an option" is no substitute for a design decision. Every setting here ships with
  today's behaviour as its default. [NN/g on customization](https://www.nngroup.com/articles/customization-of-uis-and-products/)
- **Show the common choice, tuck the rest away.** Keep menus where they are: layouts that rearrange themselves break the
  memory people work by. [Nielsen on progressive disclosure](https://jakobnielsenphd.substack.com/p/progressive-disclosure)
- **Large systems open up the same few things:** own fields ([Shopify](https://help.shopify.com/en/manual/custom-data/overview),
  [ERPNext](https://docs.frappe.io/erpnext/customize-form)), own roles ([Shopify](https://help.shopify.com/en/manual/your-account/users/roles/manage-roles)),
  rules made of a trigger, conditions and actions ([Shopify Flow](https://help.shopify.com/en/manual/shopify-flow/create/create-workflow)),
  and own document layouts ([ERPNext](https://docs.frappe.io/erpnext/print-format-builder)).

## What exists today (checked in the code on 2027-01-02)

| Area | Can be changed in the admin | Fixed in code |
|---|---|---|
| Lists | Saved views on Orders only; hidden columns on Orders and shared tables | Saved views everywhere else |
| Order rules | 3 triggers (placed, status, waiting), conditions, 5 actions, history and undo | Stock, returns, leads and payments as triggers; tags; sending a message |
| Reasons | None | Cancel, hold, lead, exchange, price cut, not delivered, stock count |
| Tags | Product tags | Customer tags are a fixed list; orders have none |
| Own fields | Product attributes | Orders, customers, suppliers, employees |
| Roles | Which of 6 roles a person has | What each role may do |
| Home page | Everything / Calls / Packing / Money, kept per device | Which cards, their order, pinned pages |
| Documents | Label wording, print settings per person | Invoice, payslip and voucher layout |
| Language | None | Admin is English |
| Features | On/off switches for some modules | |

## The list

Size: S is about one sitting, M a few, L should be split into several PRs.

### A. Make it yours

| # | Item | What the owner gets | Size | State |
|---|---|---|---|---|
| A1 | **My reasons** | Add, rename, reorder and hide the reasons staff pick: cancel, hold, lead, price cut, not delivered. Each own reason sits under a fixed meaning, so reports and money rules keep working | M | **In review** |
| A2 | **Own tags** | Coloured tags for orders and customers ("VIP", "Gift", "Call before sending"); filter by them, set them in bulk | M | **In review** |
| A3 | **Saved views on every list** | Save a filter and its columns on Customers, Products, Stock, Purchases, Spending, Leads; share it or keep it; choose the one that opens first | M | **In review** |
| A4 | **Alert numbers** | Days and limits that are fixed today (courier unpaid after 7 days, reorder within 3 days, sales window for buying) become settings | S | **In review** |
| A5 | **Own fields** | Add a field to orders, customers, suppliers and employees: text, number, date, choice, yes/no. Show it on the form, in the list, in filters, in the export and, if wanted, on print | L | **In review** (orders, customers, suppliers, employees, New order, packing sheet, invoice) |
| A6 | **My home and pinned pages** | Each person hides and orders the Home cards and pins the pages they use. Saved to their login, not the device. Managers set a starting layout per role | M | **Part 1 in review** (Home cards). Pinned pages need the owner's yes, as they change the menu |
| A7 | **Own roles** | Copy a role, tick what it may do, in plain words grouped by job. Owner-only powers stay owner-only | L | **In review** |
| A8 | **Document design** | One layout for invoice, voucher, payslip, receipt and statement: logo, footer note, which parts show, paper size, live preview. Switches, not code | L | **In review**, with own fields on the invoice and a payment receipt |
| A9 | **Rules that do more** | New triggers (stock low, return asked, lead left, payment received), new actions (add a tag, send an SMS, move to a person), and ready-made rules to start from | L | **In review** (payment received, return asked, pieces, tags, SMS, stock low, lead left) |
| A10 | **New order form, your way** | Hide, require or reorder the optional parts of New order, per store | M | **In review** |
| A11 | **Bangla admin** | A Bangla / English switch per person, starting with the pages staff use daily. Own words for a few terms, such as what each order status is called | L | **In review** (the switch, the menu, statuses, Home, Orders, one order, New order). Own words for a status and the daily order, courier, return, call and customer pages: **in review**. Inbox, stock, purchases, the products list, the money pages used daily, and sentences with a number in them: **in review**. One product, families and label printing: **in review**. Store settings, rules and delivery zones: **in review**. Reports: **in review**. The phone panel, order action dialogs, reviews, return requests: **in review**. Coupons, campaigns, bundles, flash sales, online payments, SMS notifications, Team: **in review**. Landing pages, banners, categories, social links, redirects, the homepage editor: **in review**. Catalog set-up and production: **in review**. Product import by file, Audit log, Storage, System health, AI assistant, Integrations, the buying pages, Bills to pay, Financial statements, Stock check, and the accountant's pages (journals, ledger, mapping, checks, reconciliation, budgets, loans, fixed assets, prepaid costs, month end): **in review**. The owner's summary, partners, opening balances, opening stock value, one employee, one purchase and a parcel's courier cost: **in review**. Exchanges, price approvals, stock levels and the small panels on an order, a customer, the phone and the account: **in review**. In English on purpose: login and the invite page (nobody is signed in yet, so there is no language to follow) |
| A12 | **Settings you can find** | One page listing every rule, its value now, what it was originally, who changed it, and "put it back" | M | **In review** |
| A13 | **Own reports** | Choose the figures, grouping and dates, save it, get it by message each morning | L | **In review** |

### B. Make it easier

Walk each page with its real task first, count the taps, then remove steps.

| # | Page | Look for | Size |
|---|---|---|---|
| B1 | New order (**in review**) | Fewer fields before saving, repeat a past order, fix mistakes in place | M |
| B2 | Order page (**in review**) | The next action always in the same place. The 5-step flow stays | M |
| B3 | Inbox (**in review**) | Order, stock and saved answers beside the chat | M |
| B4 | Stock and New purchase (**in review**) | One way in for goods. Asks for "Units on the bill" even when the lines already add up: is it needed? | M |
| B5 | Money | Plain words instead of accounting words; one "what do I owe, what am I owed" view | L | **In review** |
| B6 | Every page | Loading, empty and error states, 375 px, keyboard, one look for buttons and filters | M | **In review** (every page measured; failures, false "nothing here", field names, the sign-in button, one look for filters) |

Suggested order: A1, B1, A2, A3, B2, A4, A6, B4, A5, B3, A8, A7, A9, B5, A11, A10, A12, A13, B6.

## How each item is done

1. **Research:** read how two or three good products do it, read our code, and walk the task by hand. Write five to ten
   lines under "Notes" below: what was learned, what was chosen, what was left out.
2. **Plan:** the smallest version that is useful alone.
3. **Build:** tests first for anything touching money, stock or access. Design through the tokens in `DESIGN_SYSTEM.md`.
4. **Check:** tests, then look at it at 375, 1366 and 1440.
5. **PR:** then mark the state here. The owner merges and deploys.

## Limits

- Today's behaviour is the default. A store that changes nothing sees nothing change.
- No setting may alter posted books, stock history or what an order status does. Statuses can be renamed, not added:
  stock, courier, ads and accounts all depend on them.
- Asif Zone, Nasihamart and Tahafi each keep their own settings. Nothing is shared between them.
- Moving menu items, and changing the colours or the 5-step order flow, needs the owner's yes.
- No free-form code or page builder. It is the costliest part of such systems to support, and it breaks on updates.

## Notes

### A1 My reasons (2027-01-02)

- Read: [Odoo](https://www.odoo.com/documentation/19.0/applications/sales/crm/pipeline/lost_opportunities.html) keeps lost
  reasons as a plain list edited in settings. [Salesforce](https://trailhead.salesforce.com/en/content/learn/modules/picklist_admin/picklist_admin_manage)
  advises switching a choice off instead of deleting it, because old records lose a deleted one.
- Chosen: six lists on one settings page; a reason can be hidden, never deleted; an own reason on a counted list must say
  which built-in reason it counts as; the order keeps the words it was given even after a rename.
- Also fixed on the way: changing a scheduled order's date used to reset its reason to "Wants it on a date".
- Left out: exchange and stock count reasons. They decide who pays and what the books record, so their words are safe to
  change only together with those rules. Reasons shown to customers on the website are a separate piece.
- Details: [REASON_LISTS.md](../REASON_LISTS.md).

### B1 New order (2027-01-02)

- Read: [Shopify](https://help.shopify.com/en/manual/fulfillment/managing-orders/create-orders/create-draft) duplicates a past
  order with its items and customer, at current product data, and leaves discounts out. [Baymard](https://baymard.com/learn/form-design)
  advises hiding fields most people skip, and clearing an error as soon as it is fixed.
- Walked it on a phone: "Create order" came before the coupon, agreed price, "Already paid" and "Sold in the shop", so
  those could be missed. A returning customer's address filled itself in, but their items had to be searched again.
- Chosen: the button after everything that changes the price; "Same items again" on the number's history, priced as of
  today, naming what is out of stock; phone first; email, note, coupon and the name search behind buttons; missing
  fields named beside the button until fixed.
- Left out: "Where did they see us?" stays open, because the ad reports depend on staff asking. Choosing fields per store is A10.

### A2 Own tags (2027-01-02)

- Read: [Shopify](https://help.shopify.com/en/manual/shopify-admin/productivity-tools/using-tags) tags orders and customers
  with free text and adds or removes them [in bulk](https://help.shopify.com/en/manual/shopify-admin/productivity-tools/bulk-actions).
  Free text drifts into "VIP", "vip" and "V.I.P", so a filter misses some.
- Chosen: one managed list in Settings › Tags (name, colour, used on orders, customers or both); staff tick from it, one
  order or many at once; filter Orders and Customers by a tag; a customer's tags also show on their orders; a tag is
  switched off, never deleted, and every change to the list can be put back.
- Kept apart from the tags the system works out (New, Repeat buyer, VIP, COD risk), which nobody sets by hand.
- Left out: making a tag while tagging, filtering by two tags at once, tags in the CSV. Tags set by a rule are A9.
- Details: [OWN_TAGS.md](../OWN_TAGS.md).

### A3 Saved views (2027-01-02)

- Read: [Axonius](https://docs.axonius.com/docs/saved-views) lets each person choose the view a table opens with.
  [Restaurant365](https://docs.restaurant365.com/docs/manage-table-views) keeps a new view personal until it is made
  public, and only its maker can change it. [Shopify](https://help.shopify.com/manual/products/searching-filtering) lets a
  product view be renamed and deleted.
- Found here: Orders could save and delete views, but not change one or open with one. Customers lost its filters on reload.
- Chosen: one shared row of views with a menu (open first, rename, share, delete) and "Update" after a change, on Orders,
  Products, Customers, Stock and Incomplete orders. Filters on Customers and Incomplete orders now live in the address.
- Left out: Purchases (one switch) and Spending (picked by month, so a saved date goes stale); and columns saved with a
  view (hidden columns stay per person).
- Details: [SAVED_VIEWS.md](../SAVED_VIEWS.md).

### B2 Order page

- Others: [Shopify](https://polaris.shopify.com/patterns/resource-details-layout) allows one main action per page and puts it
  in the page header.
- Found here (1366 wide): the main button sat under the progress card, so a tag or a notice pushed it down, and it was gone
  after scrolling. A phone already pins it at the bottom. A shipped order had no button and no word on what happens next.
- Chosen: from a tablet up, the order number, the status, Change status and the main button are one row that stays at the top
  while the page scrolls. An order with no next step says what it waits for (`orderWaitingFor`). Steps, colours and the
  phone's bottom button are unchanged.

### A4 Alert numbers

- Others: Shopify's Stocky lets the store set the [days sales are averaged over](https://help.shopify.com/en/manual/products/inventory/stocky/inventory-management/low-stock) (30 at first).
- Found here: three courier numbers were already settings. Most of the other numbers in the code are technical limits and stay there.
- Chosen: six numbers that only decide when something is pointed out, in one card, Settings › Orders & delivery › Warnings.
- Left for later: the 30 days sales speed is averaged over (about ten screens say "30 days" in words), and the three tries
  and three days of Incomplete orders. Reports count a parcel as stuck after 5 days while Orders uses the setting (6 at
  first); which one should win is the owner's choice.
- Details: [ALERT_NUMBERS.md](../ALERT_NUMBERS.md).

### A6 My home

- Others: [Viva Connections](https://learn.microsoft.com/en-us/viva/connections/viva-connections-overview) and GitLab let a person
  arrange their own home in a separate edit mode, bring a hidden card back, and return to the built-in layout.
- Chosen: an Arrange button on Home (the Everything view) to move cards and switch them off. Saved to the login. What needs a person
  can be moved, never hidden. A card added later shows up by itself.
- Left for later: a starting layout per role, and pinned pages in the side menu (the owner decides menu changes).
- Details: [HOME_LAYOUT.md](../HOME_LAYOUT.md).

### B4 Stock and New purchase

- Others: Shopify and [ERPNext](https://docs.frappe.io/erpnext/purchase-receipt) compare what arrived with what was ordered; large
  ERPs set how far the two may differ. None was found that makes a one-item purchase repeat its own number.
- Found here: "Units on the bill" came after a stock mix-up, where a size went into the wrong box. It helps when there are several
  numbers to add up. With one number it is the same number typed twice.
- Chosen: asked only for several items or sizes, answered while it is typed, and placed under the items. The store can set always or
  optional. Record purchase and Count delivery each link to the other. One name, "Record purchase", for the form on every page.
- Left for later: fixing a counted delivery after Done.

### A5 Own fields

- Shopify calls these metafields: a field has a fixed kind, pinned ones show on the order or customer page, and the orders list
  [can be filtered by them](https://help.shopify.com/en/manual/fulfillment/managing-orders/viewing-orders/filtering-orders-with-metafields).
- Zoho Books adds [required fields and a choice to print them](https://www.zoho.com/books/help/settings/customization/custom-fields.html). Here: required on New order, and print on the packing sheet, which
  the packer needs and the customer never gets.
- Kind and place are fixed after saving and nothing is deleted, so a change in Settings can't spoil what staff already filled in.
- On the orders list the line sits under the product, where it has room, and the tags moved there too: two tags side by side widened
  the Status column.

### A8 Papers

- Zoho Books lets a store [show or hide the logo, address and footer text and pick the paper size](https://www.zoho.com/books/help/settings/pdf-templates/edit-templates.html) for each kind of document.
  Shopify's [documents](https://help.shopify.com/en/manual/fulfillment/managing-orders/printing-orders/creating-document-templates) are edited as code, which needs a developer.
- Found here: the invoice, the payslips and the newer papers were three separate layouts. Only the newer ones had a logo and receipt sizes,
  and a voucher or the last payslip was followed by a blank page.
- Chosen: five switches or fewer for each paper, a note and a size, beside an example that follows each change.
- Own fields on the invoice: Zoho Books has one switch on the field itself, ["Show in all PDFs"](https://www.zoho.com/books/kb/templates/include-custom-fields.html). Same here,
  with "customers see it" beside it, because the customer opens the same invoice in their account.
- Payment receipt: one for each payment, from the order. Its balance is today's and says so; the staff's note prints only when ticked.
- Left out: a receipt number of its own, and receipts in the customer's account.
- Details: [PAPERS.md](../PAPERS.md).

### A7 Own roles

- Shopify lets a store [make roles and duplicate them](https://help.shopify.com/en/manual/your-account/users/roles/manage-roles); its own
  built-in roles can't be edited. Zoho Books advises the same: [clone a role, then change it](https://www.zoho.com/books/kb/users-and-roles/create-custom-roles.html).
- Found here: powers were already separate in the code, but only six fixed bundles could be given out. Some menu links showed for people
  the API refused, and a few pages asked for figures the person could not see.
- Chosen: copy, tick, give. Needed powers are ticked along, and nothing above a manager can be given.
- Checked by making one role for each group of powers and opening that role's pages.
- Details: [OWN_ROLES.md](../OWN_ROLES.md).

### A9 Rules

- Shopify Flow starts from [tagging and holding orders by risk or value, and low stock](https://help.shopify.com/en/manual/shopify-flow/getting-started/workflow-examples),
  with ready-made flows to begin from. Zoho Inventory's rules [run on orders, purchases, bills and invoices](https://www.zoho.com/inventory/help/settings/automation.html)
  and send an email, change a field or call a program.
- Found here: a good base (preview of last month, log, undo), but only three starts, and nothing a rule did could be filtered later.
  The change history showed the program's own words ("minTotal 3000").
- Chosen for part 1: what still concerns one order. Two starts (a customer pays, a customer asks for a return), two conditions
  (pieces, a tag on the order), one step (put a tag on the order or the customer), three ready-made rules, history in plain words.
- Chosen for part 2: an SMS to the customer. Klaviyo advises [quiet hours for order updates too](https://help.klaviyo.com/hc/en-us/articles/4408737146651-Guide-to-SMS-and-MMS-Quiet-Hours-in-Flows),
  so it goes out by day only, with a daily limit per phone, and shows its cost in SMS before saving.
- Chosen for part 3: stock low and lead left. Shopify's stock trigger gives the
  [earlier quantity](https://community.shopify.com/t/how-can-i-set-up-location-specific-low-stock-alerts-in-my-dual-warehouse-setup/152208) so a flow can tell "just
  ran low" from "still low"; here that is read from the stock history. Zapier's ready-made flows for people who left
  [start from a basket value and make a task](https://zapier.com/templates/details/create-follow-up-task-for-high-value-abandoned-checkouts-today-7afa4fcd510a).
  One task per product, not per size: a bulk order can take eight sizes low at once.
- Left out of part 3: an SMS to people who left (owner decision), and a draft purchase made by a rule.
- Left out: calling other programs, and rules that change a status, a price or a courier booking.
- Details: [RULES.md](../RULES.md).

### B5 Money

- Xero's dashboard puts [invoices owed to you next to bills to pay](https://www.xero.com/my/accounting-software/dashboard/), with what is overdue,
  and a figure opens what is behind it.
- Found here: plain words and Bills to pay were done on 2026-12-17. But "Customers still owe" on the Overview opened an accountant's page,
  and no page said who owes, how much and for how long.
- Chosen: a switch on Bills to pay, You owe / Owed to you, from the same books. Call the customer or open the order from the row.
  Money paid before delivery is listed apart: the shop owes those customers goods, not money.
- Left as it is: the Overview's own figure still takes advances off; the new page says so.
- Details: [FINANCE_SIMPLE.md](../FINANCE_SIMPLE.md).

### A11 Bangla admin

- Shopify keeps the language on [the person's own account](https://help.shopify.com/en/manual/your-account/languages): it changes what that person sees, never the shop.
- The [Joomla](https://docs.sandbox.joomla.org/Bengali_Style_Guide) guide for Bangla warns against bookish language and keeps short forms (SKU, COD) as they are.
- Found here: 550 screens with their words written straight into them, about 2,200 different phrases in the shared parts alone. Rewriting them all at once would be risky.
- Chosen: one list of phrases and the shared buttons, labels, tables and dialogs looking theirs up. A phrase not in the list stays English,
  so the rest can follow page by page. English is unchanged for everybody who doesn't pick Bangla.
- Left for later: the other pages, sentences with a name in them.
- Sentences with a number ("5 on orders") are found by putting `{n}` where the number stands, so the pages keep writing them as they do and only the list grows.
- Own words for a status: BigCommerce lets a shop [rename its statuses, not add or remove any](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_163947096513.html), and [put a name back](https://avada.io/blog/order-status/). There the new name also goes out in emails.
  Chosen: the same, but for staff only, since "To call" is a note to the team and not news for a customer. Two statuses can't share a name. Details: [STATUS_NAMES.md](../STATUS_NAMES.md).
- Details: [ADMIN_LANGUAGE.md](../ADMIN_LANGUAGE.md).

### B3 Inbox

- Shopify Inbox shows the [customer's profile and order history inside the chat](https://changelog.shopify.com/posts/provide-a-better-shopper-experience-with-richer-customer-context-in-shopify-inbox),
  and a product link can be sent from it. Gorgias fills order data into [ready-made replies](https://docs.gorgias.com/macros/macro-variables).
- Found here: saved answers were used only by the automatic draft. To use one by hand, or to quote a price or a tracking link, staff left the chat.
  At 1280 × 800 the header and the reply box left almost no room for the messages, and a long chat opened at its oldest message.
- Chosen: three buttons over the reply box, one tap to add the words, a person still sends. Closed until asked for.
- Details: [INBOX_HELPER.md](../INBOX_HELPER.md).

### A10 New order form, your way

- Read: shops ask [Zoho](https://help.zoho.com/portal/ja/community/topic/feature-request-option-to-hide-default-system-fields-on-items?page=2) for a way to hide
  built-in fields they never use. In [Odoo](https://apps.odoo.com/apps/modules/14.0/web_custom_modifier) hiding a field or making it required takes an add-on.
- Found here: A3's own fields already have Don't ask / Ask / Required on New order, so the built-in parts get the same idea, plus "behind a button", which three of them already were.
- Chosen: seven optional parts (email, where they saw us, notes, coupon, agreed price, sold in the shop, already paid) and the order of the four cards. Only email, where they
  saw us and notes can be required: the others don't apply to every order. The server checks a required part too.
- Something already filled in shows even when its part is hidden, so nothing is saved that staff can't see.
- Left out: a different form per person, moving single fields between cards, and other starting values for the two ticks at the end.

### A12 Settings you can find

- Read: [VS Code](https://code.visualstudio.com/docs/configure/settings) marks every setting that differs from its default, and `@modified` in the search lists only those.
- Found here: every save is already in the settings history with who and when, and the database column holds what a new store starts with. So nothing new is stored: the
  page reads both, and a later change to a starting value can't leave this page behind.
- Chosen: All and Changed, a search, "At first … · Changed by …" under what differs, and Put back with the two values shown first. It saves like any other change, so Settings history undoes it.
- Rules kept as lists (reasons, tags, zones, SMS…) are linked with their last change. They have no single starting value to go back to.
- Left out of Put back: online payment (it needs its keys first) and label names (it would empty a list someone typed).
- Not listed: names, texts and pictures, and the money settings in Books setup, which keep their own record.

### A13 Own reports

- Found here first: Reports › Custom already builds a report (figures, period, split, compare) and saves it, mine or shared. What was missing is getting it without opening the page.
- Read: [Looker Studio](https://docs.cloud.google.com/looker/docs/studio/schedule-automatic-report-delivery) sends a saved report on a schedule with a link to the full one. Whoever sets it up always gets it.
- Chosen: "Send it to me" on a saved report: every morning, every Saturday, or the 1st. Each person sets their own, also for a report a teammate shared. It is a bell row only
  they see, and a phone notification where the phone already gets call alerts. Both are free.
- A report that follows the dates at the top of the page has no period of its own, so it can't be sent until one is chosen.
- Left out: SMS (a cost per message, and the morning brief already has one), email, sending to others, choosing the hour.

### B6 Every page

- Read (search summaries): [Primer](https://primer.style/ui-patterns/degraded-experiences): never show an empty state for something that failed. [Galaxus](https://www.galaxus.ch/designsystem/patterns/error-handling-design): keep the menu and say it where the content would be.
- Measured: all 132 menu pages at 375 px, once normally and once with their data failing. None was wider than the phone. 22 said nothing when their data failed, or hadn't yet after the wait, and Categories and Customers said there were none.
- Found too: on Reports the notice also counted the menu's badges, so it could say seven parts failed when no report had.
- Chosen: one notice in the admin frame instead of one per page, which leaves the frame's own requests out and stays away when the page already says it.
- Sign in, register, reset and checkout: the button waits until the page is ready. Pressed earlier, the browser sent the form itself and emptied it.
- Pages about one record: 7 of the 15 kinds measured with a demo record, 14 with a record that isn't there. A customer's page said "Loading…" for ever, and a money account and a reconciliation said "not found" when only the server was unreachable. `RecordNotShown` tells the two apart.
- Left: one look for filters across lists, and the record pages the demo data has nothing for (a supplier's account, purchase order, reconciliation, landing page, product family, goods receipt, purchase, tailor).
