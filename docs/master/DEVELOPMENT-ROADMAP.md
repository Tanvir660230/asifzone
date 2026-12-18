# Development roadmap

Dependency order (see MODULE-DEPENDENCY-MAP.md). Each wave is one PR with tests, browser evidence and docs, and is merged
to main. Production deploys wait for the owner (feedback: continuous improvement, hold live until asked).

| Wave | Scope | Depends on | Status |
|---|---|---|---|
| W1 | Store-settings change history + put back (`ConfigRevision`, Settings › Change history) | — | IN PROGRESS (branch `feat/erp-os-config-history`) |
| W2 | Same history for delivery zones, SMS settings, catalog settings, automation rules, finance business settings | W1 | BUILT for zones, SMS, rules (PR #287) |
| W3 | Admin-controlled feature flags (DB overrides env defaults, dependency checks, history via W1 helper) | W1 | BUILT (branch feat/erp-os-feature-flags) |
| W4 | Approval policies as configuration: price-override approval; enforced on the backend (purchase approval dropped by the owner, ERP-OS-8) | W1, W3 | BUILT (branch feat/erp-os-price-approval): price-cut approval, off until the owner sets a limit — docs/modules/approvals/ARCHITECTURE.md |
| W5 | **Production for clothing** (priority, owner 2026-12-18): switch (W1b), phone-first runs, stages, karigor account, made-to-order — docs/modules/manufacturing/REQUIREMENTS.md | W1b | P1 ready; P2–P4 need owner answers Q1–Q5 |
| W6 | Backup → restore drill script + record | — | PLANNED |
| W7 | Visual workflow builder over the rules engine (versioned; old runs keep their version) | W1, W3 | PLANNED |
| W8 | Custom saved reports (definitions only, read-only queries through the metrics registry) | — | PLANNED |

Blocked items needing the owner are listed in ../project/NEXT-TASKS.md.
