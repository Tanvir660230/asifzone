import { z } from "zod";

/**
 * Home as each person arranged it (docs/HOME_LAYOUT.md): the cards' order and the ones they hid. Only the "Everything" view
 * is arranged. `fixed` cards can be moved, not hidden: hiding what needs a person would hide the problem too.
 */
export const HOME_CARDS = [
  { id: "todo", label: "Needs action now", fixed: true },
  { id: "work", label: "Today's work" },
  { id: "today", label: "Today's figures" },
  { id: "stock", label: "Stock in one line" },
  { id: "targets", label: "This month's targets" },
  { id: "profit", label: "Profit" },
  { id: "sales", label: "Sales chart and recent orders" },
  { id: "health", label: "Payments and courier" },
  { id: "insights", label: "Insights" },
  { id: "runningOut", label: "Low stock and likely to sell out" },
  { id: "last30", label: "Last 30 days" },
] as const satisfies ReadonlyArray<{ id: string; label: string; fixed?: boolean }>;

export type HomeCardId = (typeof HOME_CARDS)[number]["id"];
export const HOME_CARD_IDS = HOME_CARDS.map((c) => c.id) as [HomeCardId, ...HomeCardId[]];
const FIXED: ReadonlySet<HomeCardId> = new Set(HOME_CARDS.filter((c) => "fixed" in c && c.fixed).map((c) => c.id));
export const isFixedHomeCard = (id: HomeCardId) => FIXED.has(id);

/** What is saved. Ids are plain text so a card removed later doesn't make an old layout unreadable. */
export const homeLayoutSchema = z.object({
  order: z.array(z.string().max(40)).max(40),
  hidden: z.array(z.string().max(40)).max(40),
});
export type HomeLayout = z.infer<typeof homeLayoutSchema>;
/** `layout: null` puts Home back as it came. */
export const updateHomeLayoutSchema = z.object({ layout: homeLayoutSchema.nullable() });

/** Every card in this person's order, each saying whether it is hidden. Cards that no longer exist are dropped; one added
 * since is shown, after the card that comes before it on the built-in Home. */
export function arrangeHome(layout: HomeLayout | null | undefined): Array<{ id: HomeCardId; hidden: boolean }> {
  const known = new Set<string>(HOME_CARD_IDS);
  const order = [...new Set(layout?.order ?? [])].filter((id): id is HomeCardId => known.has(id));
  HOME_CARD_IDS.forEach((id, i) => {
    if (order.includes(id)) return;
    const before = HOME_CARD_IDS.slice(0, i).reverse().find((b) => order.includes(b));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, id);
  });
  const hidden = new Set(layout?.hidden ?? []);
  return order.map((id) => ({ id, hidden: hidden.has(id) && !FIXED.has(id) }));
}
