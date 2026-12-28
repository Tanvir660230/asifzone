# Progress

**Read this first in a new session.** Then read NEXT-TASKS.md and the blueprint.

| Item | State |
|---|---|
| Current phase | EXECUTE (charter step 5), wave W5 (production for clothing, owner priority 2026-12-18) |
| Current module | Manufacturing |
| Current task | W5 P0–P4 built and tested (switch, phone-first runs, stages, tailor accounts, made to order). P5 (cost per piece) is already covered by Price & profit |
| Worktree / branch | `C:/dev/asifzone-erp-os`. Stack: `feat/erp-os-config-history` (#284) → `feat/erp-os-production-switch` (#285) → `feat/erp-os-production-p1` (P1–P4) |
| Local setup | API `.env` → `erpos_demo`, port 4320; web `.env.local` → 4320/3320; tests → `erpos_test` (`apps/api/.env.test`). Stop the local API before the full API suite (Postgres has 100 connections, shared) |
| Last verified checkpoint | 2026-12-18. Manufacturing + production-home API 51/51, auth matrix 20/20, web nav 80/80, e2e production-run + made-to-order (desktop + mobile) |
| Failed tests | None from this work. Local-only: 2 Redis queue tests; 2 auth tests fail only while a local API holds DB connections |
| Blockers | Merging needs the owner (Claude's merge is blocked). Owner answers Q1–Q5 would tune P2–P4 but nothing waits on them |
| Next recommended action | Owner merges #284 → #285 → production PR. Then W2 (history for zones, SMS, catalog, rules, finance settings) on a branch from main |
| Production | Nothing deployed. Deploys wait for the owner's explicit OK |

## Completed
- Discovery + audit of the repo, docs, git and runtime (2026-12-18)
- Charter Part 12 checks (blueprint §4)
- Research R-1, master blueprint, roadmap, docs structure
- W1 backend, frontend, tests, browser verification
- W1b Production switch (PR #285)
- W5 P1 phone-first runs, P2 stages, P3 tailor accounts, P4 made to order (branch feat/erp-os-production-p1)

## Human-use track (started 2026-12-27)

Branch `feat/erp-human-audit`, worktree `C:/dev/asifzone-erp-human`. Goal: a person can do every job alone, without
asking an AI to enter it. Audit: `ERP_HUMAN_AUDIT_2026-12-27.md`; design answers and what is built:
`ERP_DESIGN_PROGRAMME.md` › Human-use track.

| Step | State (2026-12-27) |
|---|---|
| Audit (all modules walked, live page use read) | Done |
| 1 Buying from a supplier | Built except the menu change: supplier picker, four ways to pay, purchase page, voucher, supplier page with Buy / Pay / Statement, short New supplier |
| F1 Private files and attachments | Built for employees (2026-12-28, branch `feat/erp-human-employees`); the bill photo on a purchase is next to use it |
| F2 One document frame | Started: voucher and supplier statement use it; order invoice and payslips still have their own |
| F6 Settings centre | Not started |
| 2 Employee profile | Built (2026-12-28): employee page, ID number, photo, ID card, papers, short Add employee |
| 3 Pay / bonus / advance | Built (2026-12-28): bonus and one-time deduction (`feat/erp-human-pay-adjust`), advance and loan with instalments (`feat/erp-human-advances`) |
| 4 Attendance and leave | Built (2026-12-28, `feat/erp-human-attendance`): daily marks, month summary, the "days not paid" rule in the admin. Leave requests, balances and holidays not started |
| 5 Expenses | Not started |

**Live (2026-12-28):** steps 1–4 above went to main with PR #370 and are deployed on Asif Zone, Nasihamart and Tahafi
(Tahafi has Payroll switched off, so the staff pages do not show there).

Open pull requests (not merged, each waits for the owner's yes):

| PR | What | State |
|---|---|---|
| #371 | A draft month's pay follows attendance, the "days not paid" rule and a new advance | CI passed |
| #372 | Spacing, alignment and labels on the staff and buying pages (contains #371) | Not looked at in a browser yet |
| #373 | One courier record per phone on every page; the call panel shows products with pictures and the address large | Not looked at in a browser yet |

Not started: 5 Expenses, F6 Settings centre, overtime and commission, leave requests / balances / holidays, cancelling
an advance and what a leaver owes, attendance permission for managers, bill photo on a purchase, Edit / Cancel purchase.

Owner decisions waiting: supplier balance on stores with stock costing off (audit §8); Buying menu to three places.

## ERP UX audit track (separate from the waves above)

Branch `feat/erp-ux-fields`, worktree `C:/dev/asifzone-erp-ux`, PR #363 against `release/all-1226`. Audit and roadmap:
`ERP_AUDIT_2026-12-26.md`; phone rules: `MOBILE_UX_GUIDELINES.md`; what to run: `REGRESSION_TESTS.md`.

| Roadmap step | State (2026-12-26) |
|---|---|
| 1 Fields | Done: 44px fields with regular 16px text on a phone, five field looks, no autofill tint, no number spinners |
| 2 Touch targets | Done: every small admin control answers across 44px on touch |
| 3 Long pages | Done: Account mapping (chips + search), Page sections (chips), Books health check (filter), Activity log (search, read-only API option), Product fields (search). Reports, Dashboard and Stock left as they are |
| 4 Laptop density on Orders and Customers | Not started: needs the owner's taste decision |
| 5 Finance check on live books | F2 done as presentation only (the cash-flow statement says where the closing money is). F1 and F4 left as they are, reasons in the audit §7. The check on live books still needs access |
| 6 Finance pages on a phone | Started: statement filters. Profit and Ledger looked at and left as they are |
| 7 Hand-built pages onto shared patterns | Not started |
| 8 Navigation changes | Not started: owner approval only |

Local setup for this track: its own Postgres data folder `C:/dev/_data/erp-ux-pg` on port 5499 (database `clothing_brand_test`,
migrated and seeded), API on 4399, web on 3399. The shared test database on 5497 belongs to another worktree: the finance
test file wipes the finance tables, so never run the API suite against it from here. Redis is not running locally: the two
queue tests fail for that reason only.
