# Shop cash sale

A customer buys at the counter, pays cash and takes the goods away. Staff record it from **Orders › New order** with **Sold in the shop** ticked.

## What one tap does

1. Creates the order like any manual order: stock goes down and prices come from the same quote.
2. Charges no delivery. The address defaults to "Bought in the shop" with district Dhaka. Anything already typed is kept.
3. Marks it Confirmed and Paid (cash), then moves it to **Delivered** with the note "Handed over in the shop".
4. Books the cash (`apps/api/src/domain/finance/shop-cash-sale.service.ts`):
   - The order is projected into the books. Its cash receipt sits in **1481 Manual receipts clearing**.
   - A settlement `SHOP-CASH-<order number>` moves it from that clearing into the shop cash account, and is posted. This uses the chosen account, or else the oldest active CASH account.
   - **Owner kept it**: an owner WITHDRAW follows, from the same cash account. The cash box ends where it started and the money shows as an owner drawing.

The order then meets every "finished" condition, so it goes straight to history.

## Rules

- **Owner kept it** needs `finance.sensitive`. Staff without it can only choose the shop cash box; the API answers 403 and creates nothing.
- Staff without `orders.adjust_price` can still sell in the shop. The waived delivery does not count as a price change; an agreed amount or free delivery chosen by hand still does.
- Before the books are started, the order is still created and handed over; the cash step is skipped.
- If the cash step fails (no cash account, closed period, …), the sale stays. The page says the cash is not in the books and links to the order. The error is logged.
- Both cash postings use idempotency keys built from the order id (`shop-cash:<id>` and `shop-cash-owner:<id>`). A retry does not book the cash twice.

## Tests

`apps/api/src/domain/finance/shop-cash-sale.integration.test.ts` covers:

- the cash box going up;
- the owner drawing;
- the 403 for staff without `finance.sensitive`;
- a staff sale without price permission.
