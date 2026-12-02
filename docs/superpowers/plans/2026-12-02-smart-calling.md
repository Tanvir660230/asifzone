# Smart calling (IP Call BD softphone, phase 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the browser softphone (PR #218) into part of the order workflow: every call logged, unanswered calls recorded as confirmation outcomes automatically, back-to-back calling through the Call now queue, caller ID, per-staff lines, call reports, and small safety helpers.

**Architecture:** A `PhoneCall` table (API module `modules/phone-calls`) is written by the browser softphone at call start and end. The softphone provider exposes call results to the confirmation call panel, which records NO_ANSWER / BUSY through the existing `recordConfirmationAttempt`. The power dialer reuses `claimNextConfirmation`. Per-staff SIP credentials live on `AdminUser`, sealed like integrations.

**Tech Stack:** Prisma/Postgres, Express, Vitest; Next.js 15 / React 19, TanStack Query, sip.js 0.21.

**Spec:** Owner request 2026-12-02 (chat): items 1–6 of the "smart calling" list.

## Global Constraints
- Admin UI English, light only, tokens/recipes only (docs/DESIGN_SYSTEM.md); works at 375px.
- No store or brand-specific branches; ships to AZ, NM, Tahafi; inert until a line is saved.
- Never auto-cancel or auto-confirm an order from call signals; only NO_ANSWER and BUSY are recorded automatically.
- No live price, stock or courier action from this feature.
- Secrets (SIP passwords) sealed at rest and only returned to the admin who registers with them.

## Review Focus
- A call started outside an order (customers page, incoming) must log without an orderId and must not touch confirmations.
- Staff cancelling within a few seconds is a mis-tap: not NO_ANSWER (threshold 20 s of ringing).
- An order that stopped being PENDING (confirmed by someone else mid-call) must not get an auto-outcome; 409 is swallowed with a toast.
- A staff extension without a password falls back to the store line, never to a half line.
- PATCH of another admin's call row is refused (404).

---

### Task 1: PhoneCall log (API)
**Files:** schema.prisma (+migration), `modules/phone-calls/{phone-calls.service,phone-calls.routes}.ts`, app.ts, shared `phone-calls.ts`, test `phone-calls.integration.test.ts`.
- `POST /api/phone-calls` {direction OUT|IN, phone, orderId?} → `{ id }` (orders.read).
- `PATCH /api/phone-calls/:id` {result, sipCode?, answered?: boolean} — own row only; sets answeredAt/endedAt/durationSec.
- `GET /api/phone-calls?orderId=` → latest 20 with admin name.
- Results: RINGING | ANSWERED | NO_ANSWER | BUSY | FAILED | CANCELLED | MISSED | DECLINED.

### Task 2: Auto outcome + call history in the order (web)
- Provider logs calls (Task 1) and emits `{ callId, orderId, result, ringingMs }` to subscribers (`useCallEnded`).
- Call panel: on NO_ANSWER or BUSY for its order → `recordConfirmationAttempt` automatically, toast "Recorded: No answer". Cancel after ≥ 20 s ringing counts as NO_ANSWER.
- Order detail: "Calls" list (time, who, result, duration).

### Task 3: Power dialer
- Orders "Call now" view: "Start calling" → `takeNextConfirmation()` → open order drawer → auto browser-call after 3 s countdown (Skip / Stop).
- After an outcome is saved in the panel while the dialer runs → next order.

### Task 4: Caller ID
- `GET /api/phone-calls/lookup?phone=` → { customerName, orders, lastOrder {id, orderNumber, status, total, createdAt} } | null.
- Incoming card shows it, "Open order" link; unknown number → "New order" (`/admin/orders/new?phone=`).

### Task 5: Per-staff lines
- `AdminUser.sipExtension`, `sipPassword` (sealed); Team page fields (users.manage); `getPhoneLine(adminId)` prefers own complete pair.

### Task 6: Call report
- `GET /api/phone-calls/stats?from&to` (audit.read): per staff calls, answered, talk time, confirmed; answer rate by hour. Card in Reports › Operations.

### Task 7: Helpers
- After NO_ANSWER / BUSY: WhatsApp link with Bangla text on the call card.
- Quiet hours: before 09:00 or from 21:00 store time, confirm first.
- Weak network badge (getStats: loss > 5% or RTT > 400 ms) and "mic silent" warning (no input level 6 s).
