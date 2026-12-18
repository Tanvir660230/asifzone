import type { NotificationEntry } from "@clothing-brand/shared";

/** One row in the bell: the newest of the alerts that say the same thing, and how many there are. */
export interface NotificationGroup {
  /** The newest alert — its title, body, link and time are what the row shows. */
  latest: NotificationEntry;
  /** Every alert in the row, newest first. */
  ids: string[];
  /** Ids still unread — opening the row marks them all read. */
  unreadIds: string[];
  count: number;
}

/**
 * The same alert repeated ("3 orders from 0171… in 10 minutes", once per checkout) is one row with "×N" — the newest one,
 * in the newest one's place — so the list shows different things instead of filling with copies. Alerts are the same
 * when their kind and title match. `items` is newest first, as the API sends it.
 */
export function groupNotifications(items: readonly NotificationEntry[]): NotificationGroup[] {
  const groups: NotificationGroup[] = [];
  const byKey = new Map<string, NotificationGroup>();
  for (const n of items) {
    const key = `${n.type}\u0000${n.title}`;
    const group = byKey.get(key);
    if (group) {
      group.ids.push(n.id);
      if (!n.readAt) group.unreadIds.push(n.id);
      group.count += 1;
      continue;
    }
    const fresh: NotificationGroup = { latest: n, ids: [n.id], unreadIds: n.readAt ? [] : [n.id], count: 1 };
    byKey.set(key, fresh);
    groups.push(fresh);
  }
  return groups;
}
