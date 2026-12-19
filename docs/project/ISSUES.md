# Issues

| ID | Found | Issue | Severity | Status |
|---|---|---|---|---|
| I-1 | 2026-12-18 | Store-settings changes kept no before/after values and couldn't be undone | High (governance) | FIXED on `feat/erp-os-config-history` (W1) |
| I-2 | 2026-12-18 | Tahafi delivery fee (charter: ৳60/৳60) can't be checked: read-only SQL access covers only asifzone and nasihamart | Medium | RESOLVED: owner says 60/120; tahafi.com public settings show 60/120 (ERP-OS-7) |
| I-6 | 2026-12-18 | Production can't be started on a store without production data: the menu is hidden until a material, recipe or run exists, and those are created inside it | High (blocks Tahafi production) | FIXED in W1b (switch in Settings › Orders & delivery) |
| I-7 | 2026-12-18 | Garment production (producer, issue fabric, CMT costs, QC, true cost) is built (M1–M5) but never used live: Asif Zone's 1,646 runs are all attar fills (0 with a producer, 0 cost entries, 0 rejects); screens are tuned for filling | High | PLANNED: docs/modules/manufacturing/REQUIREMENTS.md |
| I-3 | 2026-12-18 | Pathao/RedX adapters exist (sandbox) although the charter says no second courier is a priority | Low | DOCUMENTED; nothing removed |
| I-4 | 2026-12-18 | Demo DB copies hold absolute `http://localhost:4000/uploads/...` favicon URLs → CSP console errors on other ports | Low (local only) | OPEN (demo data, not code) |
| I-5 | 2026-12-18 | Windows supertest EADDRINUSE in long suites | Low (local only) | Known; rerun |
