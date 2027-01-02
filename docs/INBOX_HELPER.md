# Answers, products and orders beside the chat

**Customers & inbox › Conversations**, over the reply box: **Answers**, **Products**, **Orders**. On a wide screen (1280 px and up)
the panel opens beside the chat and stays open from one chat to the next. On a smaller screen it slides over the chat and closes
after one tap.

**Add to reply** puts the words under what is already typed. Nothing is sent until a person presses Send.

- **Answers**: the approved saved answers, most used first. Live values, such as the delivery time and the customer's name, are filled in.
- **Products**: what is published on the store, with today's price and the stock. The reply gets the name, the price, the sizes that
  can be bought and the link. If nothing can be bought it says "Sold out now".
- **Orders**: orders on this chat's phone number. The reply gets the order number, where it is, and the courier's tracking page if it has one.
  Staff who can't see orders don't see this button.

When WhatsApp's 24 hours are over nothing can be typed, so the words are copied instead.

Code: `apps/web/components/admin/inbox/reply-helper.tsx`, the words in `apps/web/lib/admin/reply-text.ts`, and
`GET /api/v1/admin/conversations/:id/answers`.
