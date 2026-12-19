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
