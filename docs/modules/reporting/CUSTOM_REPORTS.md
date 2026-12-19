# Custom reports (ERP OS W8)

**Where:** Admin › Reports › Custom (`/admin/analytics/custom`).
**Who:** anyone who can open Reports. The figures come from `GET /api/v1/metrics`, which checks permissions on the server for each metric.

## What it does
- Pick up to the registry's limit of **figures** from the metrics registry (`packages/shared/src/metrics/registry.ts`). Only `active` metrics can be chosen. Each figure keeps its registry definition, so a report can never invent its own formula.
- **Period:** the page's date picker, or a preset (`METRIC_PRESETS`, business-time aware).
- **Split by:** only the groupings that every chosen figure supports (`commonGroupings`). A split shows a table with CSV export; with no split you get total tiles.
- **Compare with the period before** (totals only): each tile shows its change, or "No earlier figure" when the earlier period has nothing.
- **Starters:** Sales by month, Top products, Payment methods, Cancels & returns. These are built-in saved views.
- **Save view:** saves the report as a `SavedView` with `listKey = "reports"`, per admin, through the same View bar as the order and stock lists. Deleting a view deletes only the view, never any data.

## State
The report lives in the address bar (`m` figures, `p` preset, `g` split, `c` compare), so it can be shared or saved.
- The page keeps the state in React and mirrors it with `history.replaceState`.
- It follows `popstate` and `URL_STATE_EVENT`, which is how saved views apply.
- Controls stay disabled until hydration, so a very fast first tap is never dropped.

## Safety
- The page only reads. There is no free-form formula, SQL or script: figures and groupings are fixed lists from the registry. This follows the charter rule against arbitrary code in admin-defined rules.
- Unknown or retired metric keys in a URL are dropped quietly.

## Tests
- `apps/web/e2e/admin-custom-report.spec.ts`: a starter runs, then a report is built, compared, saved, and the saved view is deleted (desktop and mobile).
- `apps/web/tests/architecture/navigation.test.ts`: the Custom tab sits under Reports.

## Later
- Charts per report (line for "by day/month" splits).
- Sharing a saved report with other staff (today views are per admin).
- Scheduled email/WhatsApp of a saved report. This is external communication, so it needs the owner's OK first.
