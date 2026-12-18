import { describe, expect, it } from "vitest";
import type { NotificationEntry } from "@clothing-brand/shared";
import { groupNotifications } from "./notification-groups";

const n = (id: string, title: string, read = false, type = "ORDER_DUPLICATE"): NotificationEntry => ({
  id,
  type,
  title,
  body: null,
  link: null,
  readAt: read ? "2026-12-17T10:00:00Z" : null,
  createdAt: "2026-12-17T09:00:00Z",
});

describe("groupNotifications", () => {
  it("folds repeats of the same alert into the newest one, keeping list order", () => {
    const groups = groupNotifications([n("1", "3 orders from 0171"), n("2", "New order"), n("3", "3 orders from 0171", true), n("4", "3 orders from 0171")]);
    expect(groups.map((g) => [g.latest.id, g.count])).toEqual([
      ["1", 3],
      ["2", 1],
    ]);
    expect(groups[0]!.unreadIds).toEqual(["1", "4"]);
  });
  it("keeps the same title of a different kind apart", () => {
    expect(groupNotifications([n("1", "Heads up", false, "A"), n("2", "Heads up", false, "B")])).toHaveLength(2);
  });
  it("is empty for no alerts", () => {
    expect(groupNotifications([])).toEqual([]);
  });
});
