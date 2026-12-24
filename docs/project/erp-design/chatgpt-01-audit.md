Redesign Admin UX
You said:
You are my senior product designer for an e-commerce ERP / store admin. I'm the developer; the owner runs 3 small Bangladeshi online shops (clothing, attar, caps) on this one codebase. Staff work mostly on PHONES; the owner checks numbers on a laptop. Cash on delivery + Steadfast courier is the core flow: an order is called to confirm, labels are printed, packed, handed to the courier (dispatch scan), and returns are scanned back in.

Attached: today's screens (desktop 1440px: Dashboard, Orders list, Order detail, Stock, Money overview, Reports overview; phone 390px: Dashboard, Orders, Order detail, Packing). Demo data, so numbers are fake.

Design rules I must keep: light theme only, calm Apple-like (think Apple Business / Linear / Shopify Polaris calm, NOT purple gradients, NOT glassmorphism everywhere, no emoji icons). Inter font, neutral ink greys on a warm cream background, white cards, status colours success/warning/danger/info. Everything must work at 375px wide.

The modules (sidebar), with their pages:
1 Dashboard
2 My work (tasks)
3 Orders: All orders, Calls, Incomplete (abandoned checkouts), Packing, Dispatch scan, Returns (Returns in, Return requests, Part deliveries, Collected less, Exchanges, Returns history), Today's work, Courier (Steadfast panel work), Order history, Product labels; plus Order detail, New order, Calling mode, Print labels
4 Products: All products, Group colours, Families, Categories, Variant options, Import/export, Catalog setup (11 settings pages)
5 Stock & buying: Stock, Buying (Goods in, Purchases, Purchase orders, Goods receipts, Supplier returns, Landed costs), Stock count, Suppliers & bills (Dues, Bills, Suppliers), Production (Home, Runs, Recipes, Materials, Tailors), Records (History, Material usage, Stock check, Packaging)
6 Customers & inbox: Conversations, Customers + detail, Saved answers, Reviews
7 Marketing & store: Landing pages, Ads, Discounts (Flash sales, Coupons, Bundles), SMS campaigns, Online store (Homepage, Banners, Social links, Redirects)
8 Money & books: Overview, Cash & accounts (My cash, Accounts, Loans), Money coming in (Steadfast check, Payouts, Customer payments, Costs, Refunds, Online checkouts, Gateway monitor), Bills to pay, Spending (All, Expenses, Prepaid), Profit (By order & product, Month by month), Owner/partners/staff (Equity, Payroll), Books (Month-end, Statements, Sales, Ledger, Journals, Fixed assets, Budgets, Exceptions, Records, Bank reconciliation)
9 Reports: Overview, Sales, Products, Customers, Marketing, Operations, Custom, Price planner, Purchasing reports, AI assistant
10 Settings: Store & branding, Payment methods, Delivery zones, Rules, SMS, Books setup (7), Team & audit log, System health & storage
Most used (5 days): All orders 215 opens, Dashboard 75, Print labels 44, Customer detail 32, Inbox 18, Profit 15.

Please give me, concretely:
A) How the UI is today — strengths and the 10 biggest UI/UX problems you see in these screens (be specific: which screen, what element).
B) Information architecture: is this module/page grouping right? Propose a better grouping (where each page should live, what to merge, what to hide), keeping it simple for phone staff.
C) For each module, 2-4 ideas to make it more advanced and modern (smart defaults, next-best-action, inline editing, keyboard/command palette, live status, AI summaries, etc.) — only ideas that fit a small COD shop.
D) A visual direction in one paragraph (layout, hierarchy, density, colour use for status/urgency, type scale) that stays calm and light.
E) The order you would redesign the modules in, highest value first.
Keep it structured with headings. Later I will ask you for redesign images module by module.
Show more
ChatGPT said:
ERP Product Design Audit & Redesign Strategy

My overall assessment: the current UI has a strong foundation, but it still feels like a collection of well-designed admin pages rather than one intelligent operating system for a small e-commerce business.

The visual direction is already close to what I would recommend. I would not rebuild the design language from scratch. I would improve the information architecture, operational workflows, mobile experience, information hierarchy and contextual intelligence.

The most important principle should be:

Staff should know what to do next without having to understand the entire ERP. The owner should understand the business without opening 10 different reports.

I'll evaluate this as a product intended for three different shops operating on one codebase, with COD and Steadfast as the primary operational workflow.

A. Current UI audit
1. What is already good

Visual consistency

Neutral backgrounds, white cards, rounded surfaces and restrained shadows create a good foundation.

Order management

Search, filters, status tabs and quick actions are already present.

Mobile direction

Bottom navigation is a good decision for staff who primarily use phones.

Operational visibility

Stock, money, orders and reports have distinct destinations.

Other strengths:

Good use of status pills.

Consistent button styling.

Global search in the desktop header.

Useful order progress timeline.

Packing has a dedicated workflow rather than being buried inside order details.

The dashboard attempts to surface problems rather than showing only statistics.

Desktop navigation has room for advanced functionality.

These are worth preserving.

2. The 10 biggest UI/UX problems
1. Dashboard has too many competing priorities
High priority
apps.shopify.com

Screen: Desktop and mobile Dashboard.

The "Needs your attention" section currently combines:

Books haven't started.

Site errors.

Risky orders.

COD orders pending over 48h.

Follow-up calls.

Courier issues.

Return requests.

Payments to reconcile.

Low-stock items.

The problem is that these are not equally important.

A website error and a pending accounting task shouldn't compete visually with an order that needs immediate confirmation.

Redesign:

Divide the dashboard into three sections:

Needs action now.

Today's operations.

Business overview.

Show a maximum of 3–5 prominent urgent items, followed by secondary tasks.

Each item should have an action, not simply a link.

Example:

Problem

	

Recommended action




38 COD orders overdue

	

Review orders




4 courier issues

	

Resolve issues




3 risky orders

	

Verify customers




18 low-stock variants

	

Review buying

2. Order list is too information-dense on mobile
Very high priority

Screen: Orders desktop and mobile.

The desktop table is reasonable, but the mobile layout attempts to carry too much information from the desktop version.

The mobile order card contains:

Customer name.

Order ID.

Date.

Product.

Price.

Payment method.

Status.

Duplicate warning.

Customer score.

Courier action.

This produces tall cards and requires unnecessary scrolling.

Redesign:

Make the mobile order card prioritize four things:

Customer name and phone.

Product and variant.

Total amount and COD.

Current status and next action.

Put secondary information behind an expandable section.

Also, make the primary action contextual.

For example:

Pending → Call customer.

Confirmed → Start packing.

Packed → Book courier.

Shipped → Track parcel.

Return requested → Review return.

3. Dashboard and order pages don't have a sufficiently unified workflow

Screen: Dashboard, Orders, Order detail and Packing.

The user currently has to understand different sections to complete a single order.

For example:

Dashboard → Orders → Order detail → Packing → Courier.

The system should understand that these are connected stages of one operational process.

Redesign:

Create a unified order lifecycle:

New order

Created from website, inbox or manually.

Confirmation

Customer called and verified.

Packing

Stock reserved, label prepared, parcel packed.

Dispatch

Courier booking and physical handover.

Delivery

Delivered, payment reconciliation or exception.

Returns

Return scan, physical receipt and stock disposition.

Every screen should understand the current stage and expose the next relevant action.

4. Order detail doesn't provide enough operational context above the fold

Screen: Mobile Order detail.

The progress indicator and sticky "Mark shipped" button are good.

However, the most important information is distributed across different sections.

Redesign:

At the top of the page, show:

Order status.

Order value.

Payment status.

Customer verification status.

Product and variant.

Delivery destination.

Next action.

Add a compact order intelligence section:

Customer history · Previous orders · Delivery success · Duplicate order warning

The owner and staff should understand the risk before booking a parcel.

5. Packing workflow is unnecessarily separated into multiple concepts

Screen: Mobile Packing.

The current interface has:

Goods in.

Print.

Pack.

Handover.

This is logically correct, but the presentation makes it feel like a checklist rather than a continuous workflow.

Redesign:

Create one packing workspace with four stages.

Tonight's packing

Live workflow

01

Ready

02

Labels

03

Packed

04

Handover

9

Orders ready for packing

Next action

Scan the first order to begin packing.

The counts should update automatically.

6. Stock page has a confusing financial and operational hierarchy

Screen: Desktop Stock.

The stock page shows:

Stock value ৳0.

Needs attention 9.

Reserved for orders 48.

Idle stock 55.

Data health 66 to look at.

The biggest issue is that the stock value and operational stock quantities are displayed at the same level without explaining the difference.

The page says costing starts at go-live, but the user may interpret ৳0 as having no inventory value.

Redesign:

Separate:

Physical stock.

Reserved stock.

Available stock.

Incoming stock.

Inventory valuation.

Clearly distinguish unavailable costing data from an actual zero valuation.

Also, make stock count the main operational action when opening the module.

7. Money overview is visually attractive but not decision-oriented

Screen: Money & books.

The top-level money screen has:

December so far.

Money you hold.

Where your money is.

Quick actions.

Books haven't started.

But it doesn't immediately answer the questions a small shop owner actually needs:

How much money came in?

How much is stuck with Steadfast?

How much is owed to suppliers?

How much did I spend?

How much actual profit did I make?

What needs reconciliation?

Redesign:

Put cash position and outstanding money first.

A better hierarchy:

Available cash.

Bank and mobile financial balances.

Courier receivables.

Customer receivables.

Supplier payables.

Expenses.

Realized profit.

8. Reports page lacks a strong business-performance narrative

Screen: Reports overview.

The current screen contains targets, sales, orders, average order, delivered, returns, cancellations and profit.

These are useful metrics, but there isn't a clear relationship between them.

For example, the owner needs to understand why sales increased or why profit decreased.

Redesign:

Add a business performance summary:

Orders placed.

Orders delivered.

Delivery success rate.

Return rate.

Revenue from delivered orders.

Gross profit.

Advertising expenditure.

Net profit.

Average order value.

Most importantly, explain changes.

Example:

"Profit decreased 12% because courier expenses increased and delivery success declined."

Only show such explanations when supported by the actual data.

9. Global navigation is too module-oriented and not task-oriented

Screen: Desktop sidebar and mobile bottom navigation.

The sidebar is organized around business departments.

This is fine for the owner, but not ideal for staff.

A packing employee doesn't need to navigate the entire ERP to find today's packing tasks.

Redesign:

Make My work the operational starting point.

Staff should see only:

Orders to confirm.

Orders to pack.

Labels to print.

Parcels to hand over.

Returns to receive.

The owner can access the full system.

10. Visual and interaction inconsistencies

Screens: Across the application.

Specific issues:

Product thumbnails appear broken in the supplied order screens.

Some desktop pages have inconsistent visual density.

Important actions sometimes look similar to secondary actions.

Too many counts and badges compete for attention.

The top-level desktop navigation and mobile navigation have different information architectures.

The global search and quick-create controls are useful but aren't developed into a complete command system.

Redesign:

Create a proper component system:

One consistent card structure.

Standardized spacing.

Standardized status components.

Predictable action placement.

Consistent empty, loading, error and success states.

Reusable mobile and desktop interaction patterns.

B. Information architecture redesign
My recommendation

Keep the 10 business modules conceptually, but reorganize how users access them.

I would not expose every page to every staff member.

The current architecture is feature-oriented. The new architecture should be workflow-oriented for staff and business-oriented for the owner.

Proposed primary navigation

1. Home

Everyone

Personalized daily dashboard and next actions.

2. Orders

All customer order and delivery operations.

3. Products & stock

Catalog, inventory, purchasing and production.

4. Customers

Customer records, inbox, reviews and communication.

5. Money

Cash, accounts, courier settlements, bills and books.

6. Growth & reports

Marketing, storefront, advertising and analytics.

7. Settings

Configuration, users, permissions and system management.

My work should remain accessible from Home and the mobile navigation, rather than becoming a separate top-level business department.

Detailed page placement
1. Home

Page

	

Decision




Dashboard

	

Keep as Home




My work

	

Integrate into Home




Today's work

	

Make a dedicated work queue




Notifications

	

Global notification centre

My work should be personalized by role.

2. Orders

I recommend keeping the order-related pages together.

Existing page

	

New placement




All orders

	

Orders → All




Calls

	

Orders → Confirmation




Incomplete

	

Orders → Incomplete




Packing

	

Orders → Packing




Dispatch scan

	

Orders → Dispatch




Returns in

	

Orders → Returns → Received




Return requests

	

Orders → Returns → Requests




Part deliveries

	

Orders → Returns & exceptions




Collected less

	

Orders → Returns & exceptions




Exchanges

	

Orders → Returns → Exchanges




Returns history

	

Orders → Returns → History




Courier

	

Orders → Courier




Order history

	

Orders → History




Product labels

	

Orders → Labels




Order detail

	

Order detail




New order

	

Global create action




Calling mode

	

Integrated Confirmation mode




Print labels

	

Integrated Labels workflow

Important: Don't make Calls, Packing and Dispatch completely independent systems. They should be different operational views of the same orders.

For mobile, use horizontal sub-navigation:

All · Confirm · Pack · Dispatch · Returns

Courier, history and labels can live inside More.

3. Products & stock

I would merge Products and Stock & buying into one primary module.

Products & stock

Product catalog

All products

Group colours

Families

Categories

Variant options

Import / export

Inventory

Stock overview

Stock count

Stock history

Material usage

Stock check

Packaging

Buying

Goods in

Purchases

Purchase orders

Goods receipts

Supplier returns

Landed costs

Suppliers

Suppliers

Bills

Dues

Production

Production home

Runs

Recipes

Materials

Tailors

Catalog settings

Why?

Because products, variants, stock, purchasing and production are directly connected.

For example, when the owner purchases raw materials, the system should understand how those materials affect production and finished-goods inventory.

Don't make staff switch between unrelated-looking modules to complete this.

4. Customers

Merge Customers & inbox into one destination.

Inbox.

Conversations.

Customers.

Customer details.

Saved answers.

Reviews.

Customer details should become a unified customer profile.

Include:

Contact details.

Order history.

Purchase frequency.

Previous delivery performance.

Preferred sizes and colours.

Customer notes.

Conversations.

Refunds and exchanges.

5. Money

Keep Money & books as a dedicated module.

Reorganize it:

Money

Overview

Cash & accounts

My cash

Accounts

Loans

Money coming in

Steadfast reconciliation

Payouts

Customer payments

Online checkouts

Gateway monitor

Refunds

Money going out

Expenses

Prepaid expenses

Bills to pay

Profit

By order and product

Month by month

People & ownership

Equity

Payroll

Books

Month-end

Statements

Sales

Ledger

Journals

Fixed assets

Budgets

Exceptions

Bank reconciliation

Records

One important change: rename "Spending" to "Money going out" or keep Spending as the group label with expenses and prepaid expenses beneath it.

Avoid showing advanced accounting pages to ordinary packing or order-confirmation staff.

6. Growth & reports

Merge Marketing & store with Reports as one owner-facing module, but keep clear internal sections.

Section

	

Pages




Marketing

	

Ads, discounts, flash sales, coupons, bundles, SMS campaigns




Storefront

	

Landing pages, homepage, banners, social links, redirects




Performance

	

Sales, products, customers, marketing, operations




Analysis

	

Custom reports, price planner, purchasing reports




Intelligence

	

AI assistant

I would keep the AI assistant inside this section, with contextual AI assistance also available elsewhere.

7. Settings

Keep Settings separate.

Organize into:

Store & branding.

Payments.

Delivery and courier.

Automation rules.

SMS.

Accounting setup.

Team & permissions.

Audit log.

System health.

Storage.

The 11 catalog setup pages and 7 books setup pages should remain inside their relevant settings sections.

Hide advanced configuration from ordinary staff. Don't remove it from the product.

Mobile navigation

This is particularly important.

I recommend five persistent bottom navigation destinations:

Home

Orders

Inbox

Stock

More

More

Products

Buying

Production

Customers

Money

Reports

Marketing

Settings

This is close to the existing mobile navigation, so it doesn't require a completely new interaction model.

However, the bottom navigation should be configurable by staff role.

For example, a packing employee may see Home, Orders, Packing, Stock and More, while an owner sees the full navigation.

C. Advanced and modern features for each module

The objective is not to add AI everywhere.

The objective is to reduce manual work, prevent mistakes and make everyday decisions faster.

1. Dashboard / Home
intakt-suite.com

Recommended improvements:

1. Next-best-action engine

Show what needs attention based on urgency, deadlines and dependencies.

Example: "12 orders need confirmation before packing can begin."

2. Personalized work dashboard

Staff see their tasks. Owner sees all business activity.

3. Live operations status

Show live counts for new orders, calls, packing, dispatch and returns.

4. Business summary

Owner gets sales, delivered orders, profit and courier receivables without opening Reports.

2. Orders
codester.com

Recommended improvements:

1. Smart order risk scoring

Use customer history, duplicate orders, previous delivery performance and address quality.

2. One-tap confirmation

Call, record outcome, update status and add notes without navigating multiple screens.

3. Smart bulk operations

Select multiple orders to print labels, export, assign staff or perform eligible status updates.

4. Order intelligence

Detect duplicate orders, unusual quantities, missing addresses and suspicious order patterns.

One particularly valuable feature: when a customer places an order, show their previous orders and delivery history directly in the order confirmation screen.

3. Products & stock
dribbble.com

Recommended improvements:

1. Smart replenishment

Recommend purchasing quantities using available stock, reserved quantities, incoming stock and recent sales velocity.

2. Stock movement timeline

Every stock increase and decrease should be explainable.

Example: Purchased 20 → Received 20 → Reserved 3 → Sold 2 → Available 15.

3. Barcode / QR scanning

Use phone cameras for receiving goods, packing, stock counts and return intake.

4. Unified product profitability

Show product cost, packaging, landed costs, selling price and actual contribution margin.

For your three-shop architecture, product and stock data should remain store-aware. Don't allow one store's stock to accidentally appear available in another.

4. Customers & inbox
dribbble.com

Recommended improvements:

1. Unified customer timeline

Orders, calls, WhatsApp conversations, refunds and exchanges in chronological order.

2. AI conversation summary

"Customer asked about black XL jacket, confirmed COD, requested delivery tomorrow."

3. Saved reply intelligence

Recommend saved answers based on message context.

4. Customer purchase profile

Automatically show previous sizes, colours and purchasing behaviour when available.

5. Money & books
dribbble.com

Recommended improvements:

1. Courier reconciliation assistant

Compare Steadfast deliveries, COD collections, deductions and payouts. Highlight unmatched transactions.

2. Automatic expense categorization

Suggest categories for expenses, with staff confirmation where needed.

3. Actual profit calculator

Calculate delivered-order profit using actual product costs, courier costs, discounts, returns and advertising allocation.

4. Month-end assistant

Show missing entries, unreconciled transactions, incomplete stock costing and other closing exceptions.

This module should prioritize financial correctness over visual complexity.

6. Growth & reports
ringly.io

Recommended improvements:

1. Marketing attribution

Connect ads, incoming conversations and resulting orders.

2. Profit-aware advertising

Show advertising cost per delivered order, not only cost per message or placed order.

3. AI business analyst

Ask questions such as:

"Which products generated the most actual profit this month?"

4. Automated anomaly detection

Detect unusual changes in cancellation rates, delivery success, product demand and expenses.

7. Settings
dribbble.com

Recommended improvements:

1. Central rule builder

Configure COD rules, stock reservations, order escalation, notifications and automation without changing code.

2. Role-based permissions

Control access by module, page and individual action.

3. Multi-store configuration

Switch between Asif Zone, Tahafi and Nasihamart while maintaining store-specific settings.

4. System health centre

Show failed webhooks, courier sync errors, background job failures, storage and integration health.

Two additional platform-wide capabilities

These should be available across modules rather than becoming standalone modules.

A. Global command palette

Desktop keyboard shortcut Ctrl + K.

Allow users to:

Find orders.

Find customers.

Create an order.

Open stock.

Navigate to reports.

Search settings.

Execute permitted actions.

Mobile should have a strong global search accessible from the header.

B. Contextual AI assistant

AI should understand the current page.

Examples:

In Orders: "Why are these orders flagged?"

In Stock: "Which products need replenishment?"

In Money: "What is causing unreconciled balances?"

In Reports: "Explain this month's profit change."

AI should never silently change accounting records, stock or order statuses. Use suggested actions with clear approval.

D. Recommended visual direction
Recommended direction
Calm operational intelligence

The design should feel like a combination of Apple Business, Linear and Shopify Polaris: a warm cream application canvas (#F7F6F3), pure white cards, dark neutral ink (#202124), secondary grey typography, subtle borders (#EAE9E5) and restrained shadows. Use Inter throughout, with a consistent type hierarchy: 26–30px page headings on desktop, 22–24px on mobile, 16px section headings, 14px standard interface text and 12px metadata. Desktop should use a persistent 220–240px sidebar, a compact global header and a flexible content area with a sensible maximum width. Mobile should use a single-column layout, persistent five-item bottom navigation, compact cards and sticky contextual actions. Use green exclusively for successful states, amber for warnings, red for urgent or failed states, and blue for informational states. Avoid large coloured backgrounds; use lightly tinted status surfaces and small indicators. Use consistent 8px spacing increments, 10–14px card radii and restrained iconography. Every screen must remain functional at 375px without horizontal page scrolling.

Suggested design tokens

Token

	

Value




App background

	

#F7F6F3




Surface

	

#FFFFFF




Primary text

	

#202124




Secondary text

	

#777873




Border

	

#EAE9E5




Success

	

#21845B




Warning

	

#B7791F




Danger

	

#C04444




Info

	

#3977AE




Primary button

	

#202124




Font

	

Inter

Important component rules

Cards: Don't put everything inside cards. Use cards for grouped information and actions, not every individual text element.

Tables: Desktop tables should be information-dense but readable. Mobile tables should transform into well-designed cards, not shrink horizontally.

Buttons: Every page should have one obvious primary action.

Status: Status should be text plus a subtle colour indicator, never colour alone.

Forms: Use inline editing where safe, and explicit confirmation for financial or irreversible operations.

Loading: Skeletons should preserve the layout instead of causing the page to jump.

E. Redesign priority — highest value first

I would not redesign the modules in sidebar order.

I would redesign them based on how frequently they are used and how much operational impact they have.

Your usage figures reinforce this: All orders gets 215 opens in five days, while Dashboard gets 75 and Print labels gets 44. That makes Orders the most important initial investment.

Recommended redesign roadmap

Priority based on operational impact, frequency and dependency.

Orders

P0

All orders, confirmation, order details, packing, dispatch and returns.

Highest operational frequency and direct revenue impact.

Dashboard / Home

Work queue, urgency, next-best-action and business overview.

Customers & inbox

Customer history, customer verification, conversations and saved answers.

Products & stock

Inventory, stock count, buying, production and barcode workflows.

Money & books

Courier reconciliation, cash, actual profit and accounting.

Reports

Business performance, profitability, marketing attribution and AI analysis.

Growth & marketing

Ads, discounts, storefront and campaigns.

Settings

Permissions, rules, configuration and system health.

Suggested implementation phases

Phase

	

Focus

	

Objective




1

	

Orders

	

Improve daily order processing




2

	

Dashboard

	

Make work actionable




3

	

Customers

	

Improve confirmation and customer service




4

	

Stock & buying

	

Improve inventory accuracy




5

	

Money

	

Improve financial control




6

	

Reports

	

Improve business decisions




7

	

Growth

	

Improve marketing performance




8

	

Settings

	

Improve system administration

My final product recommendation

There are three architectural decisions I would make before starting the visual redesign.

1. Build around workflows, not database modules

An order is not just an order record.

It's a process involving:

Customer.

Product.

Stock reservation.

Confirmation.

Packing.

Courier.

Payment.

Delivery.

Return.

The UI should represent that relationship naturally.

2. Design for two different user experiences

Staff experience

Phone-first, task-focused, minimal navigation.

Complete tasks quickly.

Scan instead of typing.

One obvious next action.

Minimal financial information.

Owner experience

Desktop-first, business-focused, analytical.

Business performance.

Profitability.

Cash and inventory.

Staff performance.

Multi-store overview.

Both experiences must use the same underlying data and permissions.

3. Make every operational screen answer three questions

What is happening?

What needs attention?

What should I do next?

If every module follows this principle, the ERP will feel substantially more intelligent without becoming visually complicated.

The redesign sequence I would personally follow
Start with Orders
First redesign target
dreamship.com

I would begin with the Orders module and establish the new design system there.

Specifically, redesign these five screens first:

All orders — desktop and mobile.

Order detail — desktop and mobile.

Confirmation / Calling mode.

Packing.

Dispatch scan.

Once these are correct, the same component system can be reused across the rest of the ERP.

One architectural rule I would strongly enforce: Every new feature, setting, automation, status rule and operational preference should be configurable from the backend wherever practical. Avoid hardcoded business behaviour that requires code changes just because the owner wants to change how a shop operates.

That will make this a scalable multi-store ERP rather than a collection of individually customized admin pages.

ChatGPT can make mistakes. Check important info.
Latest response




Think