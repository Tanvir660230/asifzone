import type { Permission } from "@clothing-brand/shared";

/**
 * Every admin power in plain words, grouped by the job it belongs to. Words only: who holds a power comes from the API
 * (GET /api/auth/admins), so nothing here can grant one. A test checks that each power an own role may hold is listed once.
 */
export interface PermissionGroup {
  title: string;
  powers: ReadonlyArray<readonly [Permission, string]>;
}

export const PERMISSION_GROUPS: readonly PermissionGroup[] = [
  {
    title: "Orders",
    powers: [
      ["orders.read", "See orders, calls and the packing list"],
      ["orders.manage", "Take orders, change them and move them along"],
      ["orders.cancel", "Cancel orders"],
      ["orders.adjust_price", "Change the price on an order"],
      ["orders.approve_price_cut", "Approve a large price cut"],
      ["orders.escalations", "Decide on orders nobody could reach"],
      ["orders.export", "Download orders"],
    ],
  },
  {
    title: "Parcels and returns",
    powers: [
      ["parcels.scan", "Scan parcels out and back in"],
      ["courier.manage", "Book and manage couriers"],
      ["returns.manage", "Handle returns and exchanges, put items back in stock"],
      ["returns.reverse_sale", "Mark a delivered parcel as not delivered"],
      ["courier_costs.read", "See courier costs"],
      ["courier_costs.record", "Enter courier costs"],
      ["courier_costs.verify", "Check courier costs and settle differences"],
    ],
  },
  {
    title: "Customer payments",
    powers: [
      ["payments.read", "See payments"],
      ["payments.record", "Record a payment"],
      ["refunds.manage", "Give refunds"],
    ],
  },
  {
    title: "Customers and messages",
    powers: [
      ["customers.read", "See customers"],
      ["customers.manage", "Add customers, write notes, block or mark them"],
      ["customers.message", "Send SMS to customers"],
      ["loyalty.adjust", "Change reward points"],
    ],
  },
  {
    title: "Products",
    powers: [
      ["catalog.read", "See products"],
      ["catalog.manage", "Add and change products, prices and costs"],
      ["catalog.configure", "Set up product types, templates and size guides"],
      ["catalog.export", "Download products"],
      ["products.import", "Import products from a file"],
    ],
  },
  {
    title: "Stock",
    powers: [
      ["inventory.read", "See stock"],
      ["inventory.adjust", "Change stock and count it"],
      ["inventory.count_finalize", "Make a stock count final"],
      ["costing.read", "See what stock cost and is worth"],
      ["costing.adjust", "Change what stock is worth"],
    ],
  },
  {
    title: "Buying and suppliers",
    powers: [
      ["suppliers.read", "See suppliers"],
      ["suppliers.manage", "Add and change suppliers"],
      ["purchasing.read", "See purchases and deliveries"],
      ["purchasing.manage", "Write purchase orders and supplier returns"],
      ["purchasing.approve", "Approve purchase orders and supplier returns"],
      ["purchasing.receive", "Receive goods into stock"],
      ["ap.read", "See supplier bills and what is owed"],
      ["ap.manage", "Enter supplier bills and pay suppliers"],
    ],
  },
  {
    title: "Production",
    powers: [
      ["manufacturing.read", "See production"],
      ["manufacturing.manage", "Plan production and record its costs"],
      ["manufacturing.move_stock", "Move materials and finished goods"],
      ["manufacturing.approve", "Approve and close production orders"],
    ],
  },
  {
    title: "Marketing and the website",
    powers: [
      ["promotions.manage", "Coupons, bundles and flash sales"],
      ["campaigns.manage", "Campaigns and SMS texts"],
      ["content.manage", "Banners, home page, reviews and customer messages"],
      ["storefront.configure", "Redirects and social links"],
    ],
  },
  {
    title: "Money and books",
    powers: [
      ["finance.read", "See the books and money reports"],
      ["finance.transact", "Record money in, money out and expenses"],
      ["finance.post", "Post entries and approve money movements"],
      ["finance.reverse", "Reverse posted entries"],
      ["finance.reconcile", "Match bank statements and run book checks"],
      ["finance.custody", "Hold shop cash, hand it over and count it"],
    ],
  },
  {
    title: "Reports and the rest",
    powers: [
      ["analytics.read", "See reports, with costs and profit"],
      ["analytics.export", "Download reports"],
      ["audit.read", "See who changed what"],
      ["ops.read", "See system health"],
      ["ai.use", "Use the AI assistant"],
    ],
  },
];

/** Powers that stay with the owner (and, for some, a built-in role). */
const OWNER_WORDS: ReadonlyArray<readonly [Permission, string]> = [
  ["users.manage", "Invite people and change roles"],
  ["settings.manage", "Change store settings"],
  ["finance.sensitive", "See salaries and partners' money"],
  ["finance.configure", "Set up accounts and partners"],
  ["finance.period_close", "Close and reopen months"],
  ["finance.approve_high_value", "Approve large payments"],
  ["ai.execute", "Confirm changes the AI assistant proposes"],
  ["orders.delete", "Delete orders"],
  ["catalog.purge", "Delete products for good"],
  ["promotions.purge", "Delete coupons for good"],
  ["ops.repair", "Run system repairs"],
  ["inventory.approve", "Approve stock count losses over the limit"],
];

const WORDS = new Map<string, string>([...PERMISSION_GROUPS.flatMap((g) => g.powers), ...OWNER_WORDS]);

/** A power in plain words; one without words shows its name rather than hiding. */
export const permissionWords = (permission: string): string => WORDS.get(permission) ?? permission;

type Needs = Partial<Record<Permission, readonly Permission[]>>;

/** The ticks after ticking or clearing some powers. Ticking brings what they need; clearing takes what needed them. */
export function setPowers(ticked: ReadonlySet<Permission>, powers: readonly Permission[], on: boolean, needs: Needs): Set<Permission> {
  const next = new Set(ticked);
  const add = (p: Permission) => {
    if (next.has(p)) return;
    next.add(p);
    needs[p]?.forEach(add);
  };
  const clear = (p: Permission) => {
    if (!next.delete(p)) return;
    for (const other of [...next]) if (needs[other]?.includes(p)) clear(other);
  };
  powers.forEach(on ? add : clear);
  return next;
}
