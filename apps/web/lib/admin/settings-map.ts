import { ancestryOf, isNodeAllowed, navNode, resolveNavNode, type NavAccess } from "@/lib/admin/navigation";

/**
 * Every setting, in one grouped list (ERP redesign 2026-12-17). Settings used to have three layers of navigation at once —
 * the shell's tab row, the page's own category rail and a "Related setup" box — and some settings lived in each. Now there
 * is one list, the way Shopify and Stripe arrange settings: the group, then the page. The Store settings page's panes and
 * the separate settings pages sit side by side in it.
 */
export type SettingsIcon =
  | "store"
  | "contact"
  | "orders"
  | "checkout"
  | "zones"
  | "rules"
  | "payment"
  | "integrations"
  | "ads"
  | "labels"
  | "papers"
  | "neworder"
  | "allrules"
  | "reasons"
  | "statuses"
  | "tags"
  | "fields"
  | "sms"
  | "team"
  | "audit"
  | "books"
  | "health"
  | "storage";

export interface SettingsItem {
  id: string;
  label: string;
  hint: string;
  href: string;
  icon: SettingsIcon;
  /** Manifest node whose capability / flag decides who sees the item. */
  nodeId: string;
  /** Words people search with (the old quick-find terms). */
  keywords: string;
  /** For a pane of /admin/settings: which `?pane=` value. */
  pane?: string;
}

export interface SettingsGroup {
  label: string;
  items: SettingsItem[];
}

export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  {
    label: "Store",
    items: [
      { id: "branding", label: "Store & branding", hint: "Name, logos, SEO, newsletter", href: "/admin/settings?pane=branding", pane: "branding", icon: "store", nodeId: "settings.store", keywords: "store name currency tagline logo favicon seo google search social sharing newsletter" },
      { id: "contact", label: "Contact & support", hint: "Phone, WhatsApp, chat, address", href: "/admin/settings?pane=contact", pane: "contact", icon: "contact", nodeId: "settings.store", keywords: "email phone whatsapp call live chat floating button legal name address support hours" },
    ],
  },
  {
    label: "Selling",
    items: [
      { id: "operations", label: "Orders & delivery", hint: "Returns, calls, courier follow-up, warnings", href: "/admin/settings?pane=operations", pane: "operations", icon: "orders", nodeId: "settings.store", keywords: "return exchange policy product order sort best selling newest category dispatch confirmation call unanswered escalate stuck in transit courier return fee warnings alerts duplicate order hours reorder days run out unpaid courier sotorko" },
      { id: "shipping", label: "Checkout, tax & rewards", hint: "COD, online pay, VAT, points", href: "/admin/settings?pane=shipping", pane: "shipping", icon: "checkout", nodeId: "settings.store", keywords: "cash on delivery cod online payment sslcommerz eps bkash nagad card tax vat reward loyalty points" },
      { id: "labels", label: "Label names", hint: "Your own words for products on shipping labels", href: "/admin/settings?pane=labels", pane: "labels", icon: "labels", nodeId: "settings.store", keywords: "label shipping sticker print bangla name wording supplier packer jacket koti translate rename product name" },
      { id: "neworder", label: "New order form", hint: "What staff fill in on New order, and in which order", href: "/admin/settings?pane=neworder", pane: "neworder", icon: "neworder", nodeId: "settings.store", keywords: "new order form fields hide show required mandatory email note coupon where did they see us shop sale already paid arrange phone order entry" },
      { id: "papers", label: "Papers", hint: "How invoices, receipts, vouchers and payslips print", href: "/admin/settings?pane=papers", pane: "papers", icon: "papers", nodeId: "settings.store", keywords: "invoice voucher payslip statement print paper size a4 80mm 58mm receipt printer logo footer note signature address bill memo document design template" },
      { id: "reasons", label: "Reasons", hint: "What staff pick when they cancel, schedule or change a price", href: "/admin/settings?pane=reasons", pane: "reasons", icon: "reasons", nodeId: "settings.store", keywords: "reasons cancel hold schedule not interested call back later price change parcel returned own words rename hide list karon" },
      { id: "statuses", label: "Status names", hint: "What your team calls each order status", href: "/admin/settings?pane=statuses", pane: "statuses", icon: "statuses", nodeId: "settings.store", keywords: "order status names rename words pending confirmed processing packed shipped delivered returned own bangla" },
      { id: "tags", label: "Tags", hint: "Your own tags for orders and customers", href: "/admin/settings?pane=tags", pane: "tags", icon: "tags", nodeId: "settings.store", keywords: "tags labels colour vip gift wholesale mark order customer own filter" },
      { id: "fields", label: "Your fields", hint: "Your own things to note on orders, customers, suppliers and staff", href: "/admin/settings?pane=fields", pane: "fields", icon: "fields", nodeId: "settings.store", keywords: "custom fields own extra note gift birthday size number date choice yes no order customer supplier employee staff column" },
      { id: "zones", label: "Delivery zones", hint: "Area fees and free-delivery limits", href: "/admin/settings/delivery-zones", icon: "zones", nodeId: "settings.delivery-zones", keywords: "delivery zones shipping charge free delivery area dhaka outside" },
      { id: "rules", label: "Rules", hint: "When an order comes in, do this for me", href: "/admin/settings/rules", icon: "rules", nodeId: "settings.rules", keywords: "rules automation when then task hold assign calls note alert workflow auto" },
      { id: "payment-logos", label: "Payment logos", hint: "Badges at checkout and in the footer", href: "/admin/payment-methods", icon: "payment", nodeId: "settings.payment-methods", keywords: "payment logos badges checkout footer bkash nagad visa" },
    ],
  },
  {
    label: "Messages & connections",
    items: [
      { id: "integrations", label: "Integrations", hint: "Couriers, Meta, SMS, gateways, API keys", href: "/admin/settings?pane=integrations", pane: "integrations", icon: "integrations", nodeId: "settings.store", keywords: "api key steadfast pathao redx meta facebook tiktok pixel sms email sslcommerz eps webhook whatsapp" },
      { id: "ads", label: "Ads & tracking", hint: "When an order counts as a purchase", href: "/admin/settings?pane=ads", pane: "ads", icon: "ads", nodeId: "settings.store", keywords: "ads meta facebook tiktok pixel purchase event conversion pending confirmed placed cost goal signal tracking" },
      { id: "sms", label: "SMS messages", hint: "What customers get at each step", href: "/admin/sms-notifications", icon: "sms", nodeId: "settings.sms", keywords: "sms templates order shipped confirmed delivered message notification" },
    ],
  },
  {
    label: "Team",
    items: [
      { id: "team", label: "Team members", hint: "Who can sign in and what they can do", href: "/admin/team", icon: "team", nodeId: "administration.team", keywords: "staff admins roles permissions invite password two factor" },
      { id: "allrules", label: "All rules", hint: "Every rule, what it was at first, and who changed it", href: "/admin/settings?pane=allrules", pane: "allrules", icon: "allrules", nodeId: "settings.store", keywords: "all rules list every setting changed default original put back reset who changed overview" },
      { id: "history", label: "Settings history", hint: "Every settings change, and putting one back", href: "/admin/settings?pane=history", pane: "history", icon: "audit", nodeId: "settings.store", keywords: "settings history change undo restore put back rollback previous value who changed" },
      { id: "audit", label: "Audit log", hint: "Who changed what, and when", href: "/admin/audit-log", icon: "audit", nodeId: "administration.audit-log", keywords: "history audit who changed" },
    ],
  },
  {
    label: "Books",
    items: [
      { id: "books", label: "Books setup", hint: "Opening balances, rates, mapping, checks", href: "/admin/finance/opening", icon: "books", nodeId: "settings.books", keywords: "books opening stock value account mapping courier gateway rates tax codes health check activity" },
    ],
  },
  {
    label: "System",
    items: [
      { id: "health", label: "System health", hint: "Jobs, errors and connections", href: "/admin/system-health", icon: "health", nodeId: "administration.system-health", keywords: "system health errors jobs queue status" },
      { id: "storage", label: "Storage", hint: "Uploads, media and trash", href: "/admin/storage", icon: "storage", nodeId: "administration.storage", keywords: "storage uploads media images trash" },
    ],
  },
];

/** The groups this admin may see (empty groups dropped). */
export function settingsGroupsFor(access: NavAccess): SettingsGroup[] {
  return SETTINGS_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((item) => {
      const node = navNode(item.nodeId);
      return !node || isNodeAllowed(node, access);
    }),
  })).filter((g) => g.items.length > 0);
}

/** Is this pathname one of the settings pages (drawn inside the settings frame)? */
export function isSettingsPath(pathname: string): boolean {
  const node = resolveNavNode(pathname);
  return Boolean(node && ancestryOf(node)[0]?.id === "settings");
}

/**
 * Which item is open. On /admin/settings the pane decides (none = Store & branding, the page's default); elsewhere the
 * page's place in the menu does (every Books setup page lights "Books setup").
 */
export function activeSettingsItem(pathname: string, pane: string | null): string | null {
  const path = pathname.replace(/\/+$/, "");
  if (path === "/admin/settings") return pane ?? "branding";
  const node = resolveNavNode(path);
  if (!node) return null;
  const trail = new Set(ancestryOf(node).map((n) => n.id));
  for (const group of SETTINGS_GROUPS) {
    for (const item of group.items) if (!item.pane && trail.has(item.nodeId)) return item.id;
  }
  return null;
}

/** Search the list: every word must appear in the label, hint or keywords, in English or in the reader's language (`t`). */
export function filterSettings(groups: SettingsGroup[], query: string, t: (phrase: string) => string = (p) => p): SettingsGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return groups;
  return groups
    .map((g) => ({ ...g, items: g.items.filter((i) => words.every((w) => `${i.label} ${i.hint} ${i.keywords} ${t(i.label)} ${t(i.hint)}`.toLowerCase().includes(w))) }))
    .filter((g) => g.items.length > 0);
}
