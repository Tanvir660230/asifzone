import { afterEach, describe, expect, it } from "vitest";
import { ORDER_STATUS_NAMES } from "@clothing-brand/shared";
import { ORDER_FILTERS } from "@/components/admin/orders/order-filters";
import { formatSettingValue, settingLabel, settingPane } from "@/lib/admin/settings-fields";
import { orderReply } from "@/lib/admin/reply-text";
import { customerOrderStatusLabel, orderStatusLabel, orderStatusShortLabel } from "@/lib/format";
import { STATUS_REGISTRY, setOwnStatusNames } from "@/lib/status";

describe("a store's own status names", () => {
  afterEach(() => setOwnStatusNames({}));

  it("are what staff read, on the filter too; the others stay built in", () => {
    expect([orderStatusLabel("PENDING"), orderStatusShortLabel("PENDING")]).toEqual(["Pending confirmation", "Pending"]);
    setOwnStatusNames({ PENDING: "To call" });
    expect([orderStatusLabel("PENDING"), orderStatusShortLabel("PENDING"), orderStatusLabel("PACKED")]).toEqual(["To call", "To call", "Packed"]);
    expect(ORDER_FILTERS.find((f) => f.key === "f.status")).toHaveProperty("options.0", { value: "PENDING", label: "To call" });
  });
  it("never reach a customer, not in an Inbox reply either", () => {
    setOwnStatusNames({ PENDING: "To call" });
    expect(customerOrderStatusLabel("PENDING")).toBe("Pending confirmation");
    expect(orderReply({ orderNumber: "ORD-1", status: "PENDING", courierTrackingLink: null })).toBe("Order ORD-1: Pending");
  });
  it("are checked against the names the console really shows", () => {
    expect(Object.fromEntries(Object.entries(STATUS_REGISTRY.order).map(([s, e]) => [s, e.label]))).toEqual(ORDER_STATUS_NAMES);
  });
  it("read in the settings history", () => {
    expect([settingLabel("orderStatusWords"), settingPane("orderStatusWords")]).toEqual(["Status names", "statuses"]);
    expect(formatSettingValue("orderStatusWords", { PENDING: "To call", PACKED: "Ready" })).toBe("Pending confirmation: To call; Packed: Ready");
    expect(formatSettingValue("orderStatusWords", null)).toBe("Built-in names");
  });
});
