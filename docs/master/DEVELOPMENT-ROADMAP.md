# Development roadmap

Dependency order (see MODULE-DEPENDENCY-MAP.md). Each wave is one PR with tests, browser evidence and docs, and is merged
to main. Production deploys wait for the owner (feedback: continuous improvement, hold live until asked).

| Wave | Scope | Depends on | Status |
|---|---|---|---|
| W1 | Store-settings change history + put back (`ConfigRevision`, Settings › Change history) | — | IN PROGRESS (branch `feat/erp-os-config-history`) |
| W2 | Same history for delivery zones, SMS settings, catalog settings, automation rules, finance business settings | W1 | PLANNED |
| W3 | Admin-controlled feature flags (DB overrides env defaults, dependency checks, history via W1 helper) | W1 | PLANNED |
| W4 | Approval policies as configuration: purchase approval threshold, price-override approval; enforced on the backend | W1, W3 | PLANNED, needs owner thresholds |
| W5 | Tahafi made-to-order production (order → production order → finished goods), store capability | — | PLANNED, needs owner workflow walk-through |
| W6 | Backup → restore drill script + record | — | PLANNED |
| W7 | Visual workflow builder over the rules engine (versioned; old runs keep their version) | W1, W3 | PLANNED |
| W8 | Custom saved reports (definitions only, read-only queries through the metrics registry) | — | PLANNED |

Blocked items needing the owner are listed in ../project/NEXT-TASKS.md.
