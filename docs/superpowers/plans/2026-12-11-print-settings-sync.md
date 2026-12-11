# Print Settings Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every print page opens with the settings this person last printed with on this device (else their last anywhere, else the shop default), offers their last 3 setups as one-tap chips, and has a calibration wizard that sets the printer offset.

**Architecture:** Shared zod schemas per print surface. Per-admin JSON column `AdminUser.printPreferences` holds `{ [surface]: { last, devices: { [deviceKey]: { prefs, at } }, recent: prefs[] } }`; `StoreSetting.printDefaults` holds the shop default per surface. A small API in admin-home resolves device → account → store. Web: one hook + one bar component used by the three print pages; device key is a random id in localStorage. Legacy localStorage prefs are adopted once.

**Tech Stack:** Prisma/Postgres, Express, zod (packages/shared), Next.js 15 client pages, TanStack Query, jsPDF, Vitest, Playwright.

**Spec:** docs/superpowers/plans/2026-12-11-print-packing-programme.md (phase 1) + owner chat 2026-12-11.

## Global Constraints

- Surfaces: `shipping-labels`, `product-stickers`, `pick-list`.
- Priority: this device → this account's last → shop default → page's built-in default. Each field validated separately; a bad field falls back alone.
- Recent setups: max 3 per surface per account, newest first, no duplicates (deep-equal), pushed only when a print actually starts.
- Devices kept per account per surface: max 10, oldest `at` dropped.
- Shop default write needs permission `settings.manage`; read is any signed-in admin.
- A failed save never blocks printing; the page keeps the setting for the session.
- Offsets limited to ±5 mm (`MAX_OFFSET_MM`), copies 1–20, margin 0–20 mm, DPI 203|300.
- Admin UI: light only, tokens + `components/ui/*`, works at 375px. English UI copy (site language rule).

## Review Focus

- Template id removed from `LABEL_TEMPLATES` but still stored → page uses the next source's/default template, no crash. (Task 4 test)
- Two devices of one account: printing on PC must not change what the phone opens with. (Task 2 test)
- Staff without `settings.manage` sees no "Make shop default", and PUT returns 403. (Task 2 test)
- Server unreachable on load → page still opens with legacy/default prefs and prints. (Task 4: hook `ready` on error)
- Rapid tweaks (offset stepper) → one debounced save, not one per click. (Task 3 test)

---

### Task 1: Schema + shared types

**Files:**
- Create: `packages/shared/src/schemas/print-preferences.ts` (export from `packages/shared/src/index.ts`)
- Modify: `apps/api/prisma/schema.prisma` — `AdminUser.printPreferences Json?`, `StoreSetting.printDefaults Json?`
- Create: `apps/api/prisma/migrations/20270107100000_print_preferences/migration.sql`
- Test: `packages/shared/src/schemas/print-preferences.test.ts`

**Interfaces — Produces:**
- `PRINT_SURFACES`, `type PrintSurface`
- `shippingLabelPrefsSchema` { templateId: string ≤40, orientation: "portrait"|"landscape", marginMm 0–20, copies int 1–20, thermal bool, printerDpi 203|300, offsetXmm/offsetYmm ±5 } — all fields optional
- `productStickerPrefsSchema` { size: string ≤20, dpi: 203|300, showPrice: bool } — optional fields
- `pickListPrefsSchema` { target: "pick"|"sheets"|"both" } — optional
- `printPrefsSchemaFor(surface)`, `type PrintPrefs<S>`
- `printDeviceKeySchema` = /^[a-z0-9-]{8,40}$/
- `savePrintPrefsSchema` { device, prefs: record }, `usedPrintPrefsSchema` { prefs }, `printPrefsParamsSchema` { surface }
- `type PrintPrefsView` { prefs, source: "device"|"account"|"store"|"none", recent: prefs[], storeDefault: prefs|null }
- `sanitizePrintPrefs(surface, raw): prefs` — keeps valid fields only

- [ ] Test: `sanitizePrintPrefs("shipping-labels", { copies: 3, offsetXmm: 9, printerDpi: 600, thermal: true })` → `{ copies: 3, thermal: true }`; unknown surface rejected by `printPrefsParamsSchema`.
- [ ] Run `pnpm --filter @clothing-brand/shared test print-preferences` → FAIL, implement, → PASS.
- [ ] Migration: two `ALTER TABLE ... ADD COLUMN ... JSONB` lines; `pnpm --filter api prisma generate`.
- [ ] Commit.

### Task 2: API service + routes

**Files:**
- Create: `apps/api/src/modules/admin-home/print-preferences.service.ts`
- Modify: `apps/api/src/modules/admin-home/admin-home.routes.ts`, `apps/api/src/domain/auth/admin-routes.snapshot.txt`
- Test: `apps/api/src/modules/admin-home/print-preferences.integration.test.ts`

**Interfaces — Produces:**
- `getPrintPreferences(adminId, surface, device?): Promise<PrintPrefsView>`
- `savePrintPreferences(adminId, surface, device, prefs): Promise<PrintPrefsView>` — sets devices[device] = { prefs, at: now }, last = prefs; trims devices to 10
- `markPrintPreferencesUsed(adminId, surface, prefs): Promise<PrintPrefsView>` — recent = dedupe([prefs, ...recent]).slice(0,3)
- `setStorePrintDefault(surface, prefs): Promise<PrintPrefsView["storeDefault"]>`
- Routes (requireSelf): `GET /api/v1/admin/print-preferences/:surface?device=`, `PUT /api/v1/admin/print-preferences/:surface`, `POST /api/v1/admin/print-preferences/:surface/used`, `PUT /api/v1/admin/print-defaults/:surface` (+ `requirePermission("settings.manage")`)

- [ ] Tests (owner + a STAFF admin like saved-views test):
  - empty → `{ source: "none", prefs: {}, recent: [], storeDefault: null }`
  - store default set → other admin reads `source: "store"`
  - save on device A → A reads `source: "device"`; device B reads `source: "account"` with same prefs; then save on B with copies 2 → A still copies from A
  - used ×4 distinct → recent length 3 newest first; same prefs twice → no duplicate
  - 11 devices → 10 kept, oldest gone
  - stored junk field (`offsetXmm: 50` written directly via prisma) → dropped in view
  - HTTP: STAFF PUT print-defaults → 403; bad surface → 400; bad device key → 400
- [ ] Run `pnpm --filter api test print-preferences` → FAIL, implement, → PASS. Update route snapshot (`pnpm --filter api test admin-routes`).
- [ ] Commit.

### Task 3: Web device key + hook

**Files:**
- Create: `apps/web/lib/print-device.ts`, `apps/web/hooks/use-print-preferences.ts`
- Modify: `apps/web/lib/api/admin-home.ts`, `apps/web/lib/query-keys.ts`
- Test: `apps/web/lib/print-device.test.ts`, `apps/web/hooks/use-print-preferences.test.ts` (logic split into pure `resolveInitialPrefs` + `createDebouncedSaver`)

**Interfaces — Produces:**
- `getPrintDeviceKey(): string` — localStorage `admin:print-device`, created with `crypto.randomUUID()` (lowercase), stable
- `resolveInitialPrefs<S>(view: PrintPrefsView | undefined, legacy: Partial<PrintPrefs<S>>): { prefs, source, adoptLegacy: boolean }` — legacy wins only when view source is not "device" and legacy has fields
- `createDebouncedSaver(fn, ms = 600): { push(prefs), flush() }`
- `usePrintPreferences<S>(surface, { legacy?: () => Partial<PrintPrefs<S>>, clearLegacy?: () => void })` → `{ ready, initial, source, recent, storeDefault, save(prefs), markUsed(prefs), makeShopDefault(prefs), canMakeShopDefault }`

- [ ] Tests: device key stable across calls; `resolveInitialPrefs` cases (device beats legacy; legacy beats account/store; none+no legacy → {}); debounced saver 5 pushes in 100ms → fn called once with the last value; flush sends pending.
- [ ] `pnpm --filter web test print-device use-print-preferences` FAIL → implement → PASS. Commit.

### Task 4: Prefs bar + wire three pages

**Files:**
- Create: `apps/web/components/admin/print/print-prefs-bar.tsx`
- Modify: `apps/web/app/admin/(shell)/orders/print-labels/page.tsx`, `apps/web/lib/label-print-prefs.ts` (keep validators, legacy load/clear only), `apps/web/app/admin/(shell)/orders/product-labels/page.tsx`, `apps/web/app/admin/(shell)/orders/pick-list/page.tsx`
- Test: `apps/web/e2e/label-print.spec.ts`, `apps/web/e2e/product-labels.spec.ts` (extend)

**Interfaces — Consumes:** Task 3 hook. **Produces:** `PrintPrefsBar` props `{ source, summary: string, recent: Array<{ summary, apply() }>, onShopDefault?(): void, onMakeShopDefault?(): void }`.

Bar copy: "Using your last settings on this device" / "…from another device" / "Shop default" / "Default"; summary e.g. "3×3 sticker · 203 DPI · 1 copy". Recent as chips; "Shop default" button when storeDefault differs; "Make this the shop default" only with `settings.manage`.

- [ ] Print labels: initial options from hook (template id checked with `isLabelTemplateId`, unknown → default); every option change → `save`; print/download → `markUsed`. Remove the old save effect.
- [ ] Product stickers: size, dpi, showPrice through hook (drop `useRemembered` for these keys, adopt them as legacy).
- [ ] Pick list: `target` through hook; `print(kind)` → save + markUsed.
- [ ] e2e: set 3×3 + copies 2, reload → still 3×3/2; recent chip appears after printing; product stickers showPrice survives reload.
- [ ] `pnpm --filter web lint`, `pnpm --filter web test:e2e label-print product-labels` PASS. Commit.

### Task 5: Calibration wizard

**Files:**
- Modify: `apps/web/lib/label-pdf.ts` — add `buildCalibrationPagePdf(wMm, hMm, offset): jsPDF`
- Create: `apps/web/components/admin/print/calibration-sheet.tsx`
- Modify: `apps/web/components/orders/print-label-options.tsx` ("Calibrate printer" next to "Print test page")
- Test: `apps/web/lib/label-pdf.test.ts` (calibration offsets), e2e step in label-print.spec.ts

Calibration page: along the left edge a column of numbered ticks −5…+5 mm placed at x = 1 + n (n = −5..5, the "0" tick where the edge should be) and the same along the top edge. Wizard: step 1 print it; step 2 "Which number sits on the sticker's left edge?" (11 buttons); step 3 same for top; result `offsetXmm = clamp(current − left)`, `offsetYmm = clamp(current − top)`; step 4 print test page to confirm; save.

- [ ] Unit test: `calibratedOffset(current: number, reading: number): number` clamps to ±5 (`calibratedOffset(1, 3) === -2`, `calibratedOffset(-4, 3) === -5`).
- [ ] Implement, run tests, e2e open wizard → choose +2/−1 → offset fields show −2/+1.
- [ ] Commit.

### Task 6: Verify + PR

- [ ] `pnpm --filter api test print-preferences admin-routes`, `pnpm --filter web lint`, `pnpm --filter web test`, e2e specs above.
- [ ] Screenshots desktop + 375px of the three pages (light admin).
- [ ] impeccable / web-design-guidelines review on changed UI files; fix findings.
- [ ] PR "Print settings follow you: device, account, shop default, last 3, calibration".
