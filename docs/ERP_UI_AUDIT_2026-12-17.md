# ERP UI audit — 2026-12-17 (Tahafi first)

Owner asked: look at the whole admin, see what is used on phone and computer, and make it calmer, better aligned and
easier to focus on, at phone, tablet, laptop and desktop sizes.

## What Tahafi staff actually use (nginx, 14 days, unique ip-minute-page)

| | Active minutes | Share |
|---|---|---|
| Computer | 16,777 | 89% |
| Phone | 1,996 | 11% |

Top pages (computer + phone): Orders 5,464 + 591 · Home 2,626 + 430 · Incomplete 1,783 + 140 · one order 1,718 + 227 ·
Print labels 1,460 · New order 1,204 · Profit 687 · Stock 497 + 127 · Product labels 427 · Calls 282 + 37 · a customer
191 + 39. Phone-only work: Dispatch scan 96, Returns in 67, Stock count 56.

So: the computer is where orders are worked; the phone is for scanning, counting and a quick look. Both must be clean,
but the order pages on a laptop matter most.

## Method

14 pages × 4 widths (390 / 820 / 1366 / 1920) captured and measured (overflow, small targets, tiny text, left edges);
impeccable detector run on `app/admin` and `components/admin` (1 advisory: the classic print label's black, intended).

## Scores (0–4)

| Dimension | Score | Note |
|---|---|---|
| Layout & alignment | 3 | One left edge everywhere (16 / 24 / 248 px); no page overflows at 390. Big monitors stretched one record too wide. |
| Hierarchy & focus | 3 | Home and Orders lead with the work. A Pending order hid its call below the fold on a computer. |
| Responsive | 3 | Phone pages hold; the tablet Orders toolbar broke onto a lonely second row. |
| Consistency | 3 | A few old blocks (customer order history) still used raw status text and a link-only row. |
| States | 4 | Loading, empty and error states present on every page checked. |

## Fixed in this pass

- **P1 · Pending order on a computer:** the confirmation call now leads the side column (it was third, under the
  customer and courier cards). Phones already had it first.
- **P1 · Empty "Problems & exchanges" card** showed an empty body strip: its dialogs were counted as content. Dialogs now
  sit outside the card.
- **P2 · One record on a big monitor:** an order, a customer and New order stop at 1440 px (same left edge). At 1920 an
  item's name sat 1,100 px from its price and the name field was 600 px wide. Lists, tables and reports keep full width
  (owner decision 2026-12-04).
- **P2 · Two black buttons for one job on a phone:** the pinned "Call & confirm" steps aside while the call card is on
  screen and comes back once you scroll past it.
- **P2 · Tablet Orders toolbar:** search is narrower between 640 and 1024 px so Display and Rows stay on the same row.
- **P2 · Order cards:** "COD · Part refunded" no longer breaks into two lines beside the price.
- **P2 · Customer › Order history:** the whole row opens the order, the number never breaks, the status is the usual
  badge ("Pending", not "PENDING").
- **P3 · Calls with nothing picked:** the right side is the same quiet empty box as the list, not a raised empty card.

## Seen, left alone (on purpose)

- Status chips cut at the right edge on laptop/tablet: they scroll and already have an edge shadow.
- Home has 21 targets under 24 px (chips like "Today's work"): they are text chips with padding beyond the box; fine on
  touch in practice, revisit only if staff mis-tap.
- Menus and tabs: unchanged (owner rule — daily work one tap away, no regrouping for its own sake).
