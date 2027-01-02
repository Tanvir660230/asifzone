# My Home

Each person arranges the cards on their own Home: **Home › Arrange** (at the top; on a phone at the end of the page). Move a card up or down, switch it off, Save. **Reset** puts the
built-in Home back. It is saved to the login (`AdminUser.homeLayout`), so the phone and the computer match.

- Only the **Everything** view is arranged. Calls, Packing and Money keep their own built-in set.
- **Needs action now** can be moved but not hidden: the problem would still be there.
- The list shows only the cards that person's role can see. Hiding a card changes nothing for anyone else.
- A hidden card's own figures aren't loaded; figures another part of Home also uses still are.
- Nothing saved = the built-in Home, in the built-in order.

Code: `packages/shared/src/home-layout.ts` (the cards and the rules), `apps/api/src/modules/admin-home/home-layout.service.ts`,
`apps/web/components/admin/dashboard/arrange-home.tsx`.

## Adding a card

Add its id and name to `HOME_CARDS`, where it belongs in the built-in order, and its content to `cards` in
`apps/web/app/admin/(shell)/dashboard/page.tsx`. People who arranged their Home see it after the card that comes before it in the list.
