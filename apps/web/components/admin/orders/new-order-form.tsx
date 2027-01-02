"use client";

import { formatVariantLabel, leadDeliveryRisk, type CheckoutLeadDto, isAvailable, isBdMobileLocal, isOrderHeardFrom, maxSellableQuantity, missingNewOrderParts, type NewOrderCard, type NewOrderPart, normalizeBdPhone, offeredOwnFields, ORDER_HEARD_FROM, ORDER_HEARD_FROM_LABELS, type OrderHeardFrom, readNewOrderForm } from "@clothing-brand/shared";
import { Fragment, type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Search, User, MapPin, Package, Plus, X, CheckCircle2, Store } from "lucide-react";
import {
  adminCreateOrderSchema,
  BD_DIVISION_BY_DISTRICT,
  type AdminCreateOrderInput,
  type QuoteRequestInput,
  type Product,
  type ProductVariant,
  type AdminCustomerListItem,
  type SizeAssist,
} from "@clothing-brand/shared";
import { BackLink } from "@/components/ui/back-link";
import { ordersListHref } from "@/lib/admin/orders-return";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DistrictAreaFields } from "@/components/admin/district-area-fields";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { PageHeader } from "@/components/admin/page-header";
import { Alert } from "@/components/ui/alert";
import { SegmentedControl } from "@/components/ui/tabs";
import { useCapability } from "@/hooks/use-capability";
import { useOrderPermissions } from "@/components/admin/orders/order-domain";
import { PhoneHistoryCard, type PhoneHistory } from "@/components/admin/orders/phone-history";
import { PhoneCourierCheck } from "@/components/admin/orders/phone-courier-check";
import { PlaceReadout } from "@/components/admin/orders/place-readout";
import { PhoneReadback } from "@/components/ui/phone-readback";
import { tidyPhoneInput } from "@/lib/phone-input";
import { useAddressAutofill } from "@/hooks/use-address-autofill";
import { StaffSizeCheck, type SizeCheckLine, type SizeSwapOption } from "@/components/admin/orders/staff-size-check";
import { newOrderFieldProblem, NewOrderFields } from "@/components/admin/own-fields/new-order-fields";
import { OWN_FIELDS_KEY, useOwnFields } from "@/hooks/use-own-fields";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import * as adminOrdersApi from "@/lib/api/admin-orders";
import * as leadsApi from "@/lib/api/checkout-leads";
import { getSettings } from "@/lib/api/settings";
import * as productsApi from "@/lib/api/products";
import * as adminCustomersApi from "@/lib/api/admin-customers";
import { getQuote } from "@/lib/api/quote";
import { useQuote, quoteLineAmount } from "@/hooks/use-quote";
import { productDisplayPrice, variantDisplayPrice } from "@/lib/pricing-display";
import { formatPrice } from "@/lib/format";
import { repeatOrderLines } from "@/lib/admin/repeat-order";
import { ApiError, getErrorMessage } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { idempotencyKeyFor, settleIdempotencyKey } from "@/lib/idempotency";
import { toast } from "@/components/ui/toast";
import { safeAdminReturn } from "@/components/admin/calling/calling-href";
import { UiText, useUiWords } from "@/components/ui/ui-text";

const formSchema = adminCreateOrderSchema.omit({ items: true, couponCode: true, customerId: true, markPaid: true, confirmNow: true });
type FormValues = ReturnType<typeof formSchema.parse>;

/** What staff picked — ids and quantities only. Every amount comes from the server quote (PRICING_INVARIANTS §7). */
interface CartLine {
  variantId: string;
  productId: string;
  productName: string;
  size: string;
  color: string;
  /** Quantity ceiling for the input (D5: untracked products are limited only by the per-line maximum). */
  maxQuantity: number;
  quantity: number;
}

/** What a variant can be sold up to: a fill-to-order variant (attar) sells its filled bottles plus what can still be made,
 * which the admin product list sends as `sellable`; every other variant sells its stock. The server floors the order the same way. */
function sellableStock(v: ProductVariant): number {
  return v.sellable ?? v.stock;
}

function stockNote(trackInventory: boolean, v: ProductVariant, available: boolean): string {
  if (!trackInventory) return "not stock-tracked";
  if (v.sellable === undefined) return available ? `${v.stock} in stock` : "out of stock";
  if (!available) return "can't be made now";
  return v.stock > 0 ? `${v.stock} filled · can sell ${v.sellable}` : `can make ${v.sellable}`;
}

const FIELD_NAMES = { customerPhone: "the phone", customerName: "the name", customerEmail: "the email", shippingAddressLine: "the address", shippingDistrict: "the district", shippingArea: "the area", notes: "the note" } as const;

/** A part the store requires (Settings › New order form): where it is, and what it is called beside the button. */
const PART_FIELDS: Partial<Record<NewOrderPart, { id: string; name: string }>> = {
  email: { id: "customerEmail", name: "the email" },
  heardFrom: { id: "heardFrom", name: "where they saw us" },
  notes: { id: "notes", name: "the note" },
};

/** The form's cards in the store's order. */
function inOrder(order: readonly NewOrderCard[], cards: Record<NewOrderCard, ReactNode>) {
  return order.map((card) => <Fragment key={card}>{cards[card]}</Fragment>);
}

/** Opens a field most orders don't need. */
function AddButton({ label, onClick, className }: { label: string; onClick: () => void; className?: string }) {
  return (
    <Button type="button" variant="ghost" size="sm" className={cn("-ml-2 mt-2", className)} onClick={onClick}>
      <Plus size={14} aria-hidden="true" /> {label}
    </Button>
  );
}

/** New order inside another screen (calling mode's "make the order"): the shopper's incomplete order fills it in, and
 * saving or closing hands back to that screen instead of going to another page. */
export interface EmbeddedNewOrder {
  leadId: string;
  onCreated: (order: { id: string; orderNumber: string; customerName: string }) => void;
  onClose: () => void;
}

export function NewOrderForm({ embedded }: { embedded?: EmbeddedNewOrder } = {}) {
  const t = useUiWords();
  const router = useRouter();
  // Back to the Orders list as it was left (page, filters, sort) when this page was opened fresh.
  const [backHref, setBackHref] = useState("/admin/orders");
  useEffect(() => setBackHref(ordersListHref()), []);
  const perms = useOrderPermissions();
  // Chat to order (Inbox › Create order): the chat's name and number fill in, and the order is linked to the chat.
  const urlParams = useSearchParams();
  const embeddedLeadId = embedded?.leadId;
  const fromChat = useMemo(() => (embeddedLeadId ? new URLSearchParams({ lead: embeddedLeadId }) : urlParams), [embeddedLeadId, urlParams]);
  // Opened from calling mode ("make the order"): saving goes back there for the next customer, as does Back.
  const returnTo = safeAdminReturn(fromChat.get("return"));
  const conversationId = fromChat.get("conversation") ?? undefined;
  const chatName = fromChat.get("name") ?? "";
  const chatPhone = (() => {
    const raw = fromChat.get("phone");
    if (!raw) return "";
    const local = normalizeBdPhone(raw);
    return isBdMobileLocal(local) ? local : "";
  })();

  // --- link to an existing customer (optional) — clearing it falls back to the same phone/email
  // guest-matching the storefront checkout uses, so a repeat customer still gets recognized even
  // if staff never bother searching for them. ---
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [linkedCustomerName, setLinkedCustomerName] = useState<string | null>(null);
  const [customerQuery, setCustomerQuery] = useState("");
  const debouncedCustomerQuery = useDebouncedValue(customerQuery, 300);
  const [customerResults, setCustomerResults] = useState<AdminCustomerListItem[]>([]);

  // --- product/variant picker ---
  const [productQuery, setProductQuery] = useState("");
  const debouncedProductQuery = useDebouncedValue(productQuery, 300);
  const [productResults, setProductResults] = useState<Product[]>([]);
  const [expandedProductId, setExpandedProductId] = useState<string | null>(null);
  const [items, setItems] = useState<CartLine[]>([]);

  // --- coupon (optional, same validation the storefront uses) ---
  const [couponInput, setCouponInput] = useState("");
  const [couponCode, setCouponCode] = useState<string | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponChecking, setCouponChecking] = useState(false);

  const [markPaid, setMarkPaid] = useState(false);
  // D24: a phone order is confirmed on the call — on by default, untick to leave it Pending.
  const [confirmNow, setConfirmNow] = useState(true);
  // Staff pricing (orders.adjust_price): deliver free, and/or the amount the customer agreed to pay on the call.
  const [freeDelivery, setFreeDelivery] = useState(false);
  // Sold in the shop: paid in cash and handed over at the counter — no courier, no delivery charge. The server marks it
  // paid and delivered and books the cash into the shop cash box, or as an owner drawing when the owner kept it
  // (docs/SHOP_CASH_SALE.md).
  const [inShop, setInShop] = useState(false);
  const [cashTo, setCashTo] = useState<"CASH" | "OWNER">("CASH");
  const canKeepCash = useCapability("finance.sensitive");
  // The sale went through but its cash could not be booked (e.g. no cash account yet) — say so instead of moving on.
  const [cashNotBooked, setCashNotBooked] = useState<{ id: string; orderNumber: string; reason: string } | null>(null);
  const [customerPays, setCustomerPays] = useState("");
  const [pricingNote, setPricingNote] = useState("");
  // "Where did you see us?" — credits a phone / chat order to the ad channel that found the customer (analytics › Channels).
  const [heardFrom, setHeardFrom] = useState<OrderHeardFrom | "">("");
  // The store's own fields that New order asks for (Settings › Your fields).
  const queryClient = useQueryClient();
  const askedFields = offeredOwnFields(useOwnFields(), "orders").filter((f) => f.newOrder !== "no");
  const [ownTyped, setOwnTyped] = useState<Record<string, string>>({});
  const ownMissing = askedFields.filter((f) => newOrderFieldProblem(f, ownTyped[f.id]));
  const [submitError, setSubmitError] = useState<string | null>(null);
  const formId = useId();
  // Which optional parts this store has, and how (Settings › New order form). One behind a button opens when asked for or filled in.
  const settings = useQuery({ queryKey: ["settings"], queryFn: getSettings, staleTime: 5 * 60 * 1000 });
  const form = useMemo(() => readNewOrderForm(settings.data?.settings.newOrderForm), [settings.data]);
  const [opened, setOpened] = useState<ReadonlySet<NewOrderPart>>(new Set());
  const isShown = (part: NewOrderPart) => form.parts[part] === "show" || form.parts[part] === "must" || opened.has(part);
  const partLabel = (part: NewOrderPart, required: string, optional: string) => (form.parts[part] === "must" ? required : optional);
  const [finding, setFinding] = useState(false);
  const [repeatMissing, setRepeatMissing] = useState<string[]>([]);
  function reveal(what: NewOrderPart, fieldId: string) {
    setOpened((prev) => new Set(prev).add(what));
    requestAnimationFrame(() => document.getElementById(fieldId)?.focus());
  }

  const {
    register,
    handleSubmit,
    setValue,
    getValues,
    watch,
    formState: { errors, isSubmitting, submitCount },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      ...(chatName ? { customerName: chatName } : {}),
      ...(chatPhone ? { customerPhone: chatPhone } : {}),
      paymentMethod: "COD",
      shippingDivision: "" as FormValues["shippingDivision"],
      shippingDistrict: "",
      shippingArea: "",
    },
  });

  const shippingDistrict = watch("shippingDistrict");
  const shippingArea = watch("shippingArea");
  const customerPhone = watch("customerPhone");
  const shippingAddressLine = watch("shippingAddressLine") ?? "";
  const email = watch("customerEmail");
  const notes = watch("notes");
  const showEmail = isShown("email") || !!email || !!errors.customerEmail;
  const showNotes = isShown("notes") || !!notes || !!errors.notes;
  const showHeardFrom = isShown("heardFrom") || !!heardFrom;
  const partsMissing = missingNewOrderParts(form, { customerEmail: email, heardFrom, notes });
  const partError = (part: NewOrderPart) => (submitCount > 0 && partsMissing.includes(part) ? <p className="ui-field-error"><UiText>Fill this in</UiText></p> : null);
  const [phoneHistory, setPhoneHistory] = useState<PhoneHistory | null>(null);

  /** The phone field shows 01XXXXXXXXX once staff leave it or paste, however it was typed (Bangla digits, +880…). */
  function tidyPhone(typed: string) {
    const next = tidyPhoneInput(typed);
    if (next !== typed) setValue("customerPhone", next, { shouldValidate: true });
  }

  // District and thana fill themselves from the written address (English or Bangla); a value staff pick stays.
  const { read: placeRead, pick: pickPlace } = useAddressAutofill(shippingAddressLine, { district: shippingDistrict ?? "", area: shippingArea ?? "" }, (next) => {
    setValue("shippingDistrict", next.district, { shouldValidate: !!next.district });
    setValue("shippingArea", next.area, { shouldValidate: true });
  });

  // From an incomplete order (Orders › Incomplete › Create order): what the shopper typed and their bag fill in, once.
  const leadId = fromChat.get("lead") ?? undefined;
  const [leadName, setLeadName] = useState<string | null>(null);
  const [leadRisk, setLeadRisk] = useState<CheckoutLeadDto | null>(null);
  useEffect(() => {
    if (!leadId) return;
    let cancelled = false;
    leadsApi
      .getCheckoutLead(leadId)
      .then(({ lead }) => {
        if (cancelled) return;
        setLeadName(lead.name ?? lead.phone);
        if (leadDeliveryRisk(lead.deliveryScore) === "risky" || lead.history.returned + lead.history.cancelled > lead.history.delivered) setLeadRisk(lead);
        if (lead.name) setValue("customerName", lead.name);
        setValue("customerPhone", lead.phone);
        if (lead.email) setValue("customerEmail", lead.email);
        if (lead.shippingDistrict) setValue("shippingDistrict", lead.shippingDistrict);
        if (lead.shippingArea) setValue("shippingArea", lead.shippingArea);
        if (lead.shippingAddressLine) setValue("shippingAddressLine", lead.shippingAddressLine);
        setItems(
          lead.items
            .filter((i) => i.available && i.maxQuantity > 0)
            .map((i) => ({ variantId: i.variantId, productId: i.productId ?? "", productName: i.productName, size: i.size, color: i.color, maxQuantity: i.maxQuantity, quantity: Math.min(i.quantity, i.maxQuantity) })),
        );
      })
      .catch(() => !cancelled && setSubmitError("Couldn't load the incomplete order — fill the order in by hand."));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId]);

  // Division is derived from the chosen district rather than picked separately; the server quote resolves the
  // shipping zone from the address, exactly as for the storefront checkout.
  useEffect(() => {
    setValue("shippingDivision", (BD_DIVISION_BY_DISTRICT[shippingDistrict] ?? "") as FormValues["shippingDivision"]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shippingDistrict]);

  useEffect(() => {
    if (!debouncedCustomerQuery.trim()) {
      setCustomerResults([]);
      return;
    }
    let active = true;
    adminCustomersApi
      .listCustomers({ search: debouncedCustomerQuery, pageSize: 6 })
      .then((res) => active && setCustomerResults(res.items))
      .catch(() => active && setCustomerResults([]));
    return () => {
      active = false;
    };
  }, [debouncedCustomerQuery]);

  useEffect(() => {
    if (!debouncedProductQuery.trim()) {
      setProductResults([]);
      return;
    }
    let active = true;
    productsApi
      .listProducts({ search: debouncedProductQuery, pageSize: 6 })
      .then((res) => active && setProductResults(res.items))
      .catch(() => active && setProductResults([]));
    return () => {
      active = false;
    };
  }, [debouncedProductQuery]);

  function pickCustomer(c: AdminCustomerListItem) {
    setCustomerId(c.id);
    setLinkedCustomerName(c.name);
    setValue("customerName", c.name);
    if (c.phone) setValue("customerPhone", c.phone);
    setValue("customerEmail", c.email);
    setCustomerQuery("");
    setCustomerResults([]);
  }

  function unlinkCustomer() {
    setCustomerId(null);
    setLinkedCustomerName(null);
  }

  function addVariant(product: Product, variant: ProductVariant) {
    const forSale = sellableStock(variant);
    if (!isAvailable(product.trackInventory, forSale)) return;
    const maxQuantity = maxSellableQuantity(product.trackInventory, forSale);
    setItems((prev) => {
      const existing = prev.find((i) => i.variantId === variant.id);
      if (existing) {
        return prev.map((i) =>
          i.variantId === variant.id ? { ...i, quantity: Math.min(i.quantity + 1, maxQuantity) } : i,
        );
      }
      return [
        ...prev,
        {
          variantId: variant.id,
          productId: product.id,
          productName: product.name,
          size: variant.sizeLabel ?? variant.size,
          color: variant.color,
          maxQuantity,
          quantity: 1,
        },
      ];
    });
    setProductQuery("");
    setProductResults([]);
    setExpandedProductId(null);
  }

  /** "Same items again" on the number's history: the last order's items that can be sold now, at today's prices. */
  async function repeatLastOrder(orderId: string) {
    try {
      const { order } = await adminOrdersApi.getOrder(orderId);
      const { lines, missing } = repeatOrderLines(order.items ?? []);
      // Anything staff added while this loaded stays as it is.
      setItems((prev) => [...prev, ...lines.filter((l) => !prev.some((i) => i.variantId === l.variantId))]);
      setRepeatMissing(missing);
      setSubmitError(null);
      // The items are further down the page than the button that added them.
      if (lines.length === 0) toast.error("Nothing from the last order can be sold now");
      else toast.success(missing.length ? "Added what is still in stock. Check the items" : "The last order's items are in");
    } catch (err) {
      toast.error(getErrorMessage(err, "Couldn't load the last order's items"));
    }
  }

  function updateQuantity(variantId: string, quantity: number) {
    setItems((prev) =>
      prev.map((i) => (i.variantId === variantId ? { ...i, quantity: Math.max(1, Math.min(quantity, i.maxQuantity)) } : i)),
    );
  }

  function removeItem(variantId: string) {
    setItems((prev) => prev.filter((i) => i.variantId !== variantId));
  }

  // Size check: what staff measured on the call, kept with the order; "Change to XL" swaps the line's size in place.
  const [sizeAssist, setSizeAssist] = useState<SizeAssist | undefined>(undefined);
  function swapSize(line: SizeCheckLine, to: SizeSwapOption) {
    setItems((prev) => {
      const from = prev.find((i) => i.variantId === line.variantId);
      if (!from) return prev;
      const already = prev.find((i) => i.variantId === to.variantId);
      if (already) {
        return prev
          .filter((i) => i.variantId !== from.variantId)
          .map((i) => (i.variantId === to.variantId ? { ...i, quantity: Math.min(i.quantity + from.quantity, i.maxQuantity) } : i));
      }
      return prev.map((i) => (i.variantId === from.variantId ? { ...i, variantId: to.variantId, size: to.size, maxQuantity: to.maxQuantity, quantity: Math.min(i.quantity, to.maxQuantity) } : i));
    });
  }

  // The canonical server quote for exactly what will be submitted (items, coupon, address, linked customer) — the
  // same pipeline the storefront checkout and the order itself use. This page does no arithmetic of its own.
  const shippingDivision = watch("shippingDivision");
  const baseRequest: QuoteRequestInput = {
    items: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
    shippingDivision: shippingDivision || undefined,
    shippingDistrict: shippingDistrict || undefined,
    customerId: customerId ?? undefined,
  };
  const { data: quote, refetch: refetchQuote } = useQuote({ ...baseRequest, couponCode: couponCode ?? undefined });
  const money = (value: number | null | undefined) => (value === null || value === undefined ? "…" : formatPrice(value));

  // A coupon applied earlier is re-evaluated by every requote; if the cart changes so it no longer qualifies, say so.
  useEffect(() => {
    if (couponCode && quote && !quote.coupon) {
      setCouponError(quote.rejectedPromotions[0]?.message ?? "This coupon no longer applies to the order");
    }
  }, [couponCode, quote]);

  async function handleApplyCoupon() {
    const code = couponInput.trim();
    if (!code || items.length === 0) return;
    setCouponChecking(true);
    setCouponError(null);
    try {
      const { quote: withCoupon } = await getQuote({ ...baseRequest, couponCode: code });
      if (withCoupon.coupon) setCouponCode(withCoupon.coupon.code);
      else {
        setCouponCode(null);
        setCouponError(withCoupon.rejectedPromotions[0]?.message ?? "Could not apply coupon");
      }
    } catch (err) {
      setCouponCode(null);
      setCouponError(err instanceof ApiError ? err.message : "Could not apply coupon");
    } finally {
      setCouponChecking(false);
    }
  }

  // What the order totals before any agreed amount: the quote, less the delivery charge when it is waived here.
  const waivedHere = (freeDelivery || inShop) && quote?.shipping.resolved && !quote.shipping.waived ? quote.shipping.charged : 0;
  const computedTotal = quote ? quote.total - waivedHere : 0;
  const agreed = customerPays.trim() === "" ? undefined : Number(customerPays);
  const agreedValid = agreed !== undefined && Number.isFinite(agreed) && agreed >= 0;
  const finalTotal = agreedValid ? agreed : computedTotal;
  const agreedDiff = agreedValid ? Math.round((agreed! - computedTotal) * 100) / 100 : 0;
  const staffPricing = perms.adjustPrice && (freeDelivery || agreedValid);
  // The total staff see is our own figure (not the quote's) whenever something here changed it.
  const ownTotal = staffPricing || inShop;

  function toggleInShop(on: boolean) {
    setInShop(on);
    if (!on) return;
    // A walk-in has no delivery address: fill in where it happened, without overwriting anything typed.
    if (!getValues("shippingAddressLine")?.trim()) setValue("shippingAddressLine", "Bought in the shop", { shouldValidate: true });
    if (!getValues("shippingDistrict")) pickPlace({ district: "Dhaka", area: getValues("shippingArea") ?? "" });
  }

  // The button sits after the summary, so a missing field can be off the screen: name it beside the button too, until it is fixed.
  const toFix: string[] = submitCount > 0 ? (Object.keys(FIELD_NAMES) as Array<keyof typeof FIELD_NAMES>).filter((k) => errors[k]).map((k): string => FIELD_NAMES[k]).concat(partsMissing.map((p) => PART_FIELDS[p]?.name ?? p), ownMissing.map((f) => f.name)) : [];
  const problem = toFix.length > 0 ? `Check ${toFix.join(", ")}` : submitError;

  async function onSubmit(values: FormValues) {
    setSubmitError(null);
    if (items.length === 0) {
      setSubmitError("Add at least one item to the order");
      return;
    }
    if (partsMissing.length) {
      document.getElementById(PART_FIELDS[partsMissing[0]!]?.id ?? "")?.focus();
      return;
    }
    if (ownMissing.length) {
      document.getElementById(`own-${ownMissing[0]!.id}`)?.focus();
      return;
    }
    const ownFields = Object.fromEntries(askedFields.flatMap((f) => (ownTyped[f.id]?.trim() ? [[f.id, ownTyped[f.id]!]] : [])));
    const payload: AdminCreateOrderInput = {
      ...values,
      customerId: customerId ?? undefined,
      couponCode: quote?.coupon?.code,
      markPaid: markPaid || inShop,
      confirmNow: confirmNow || inShop,
      items: baseRequest.items,
      ...(inShop ? { soldInShop: true, shopCashTo: cashTo } : {}),
      // The quote staff are looking at — the server refuses the order (409 QUOTE_CHANGED) if its price moved.
      quoteToken: quote?.token,
      ...(conversationId ? { conversationId } : {}),
      ...(leadId ? { checkoutLeadId: leadId } : {}),
      ...(heardFrom ? { heardFrom } : {}),
      ...(sizeAssist ? { sizeAssist } : {}),
      ...(Object.keys(ownFields).length ? { ownFields } : {}),
      ...(staffPricing ? { freeDelivery, finalTotal: agreedValid ? agreed : undefined, pricingNote: pricingNote.trim() || null } : {}),
    };
    try {
      // Same payload again (double click, retry after a timeout) = same Idempotency-Key = the same order (Phase 9).
      const { order } = await adminOrdersApi.createManualOrder(payload, idempotencyKeyFor("manual-order", payload));
      settleIdempotencyKey("manual-order");
      const shopCash = (order as typeof order & { shopCash?: { error?: string } }).shopCash;
      if (shopCash?.error) {
        setCashNotBooked({ id: order.id, orderNumber: order.orderNumber, reason: shopCash.error });
        return;
      }
      if (embedded) {
        embedded.onCreated(order);
        return;
      }
      if (returnTo) {
        toast.success(`${order.orderNumber} created`, { action: { label: "Open", onClick: () => router.push(`/admin/orders/${order.id}`) } });
        router.push(returnTo);
      } else router.push(`/admin/orders/${order.id}`);
    } catch (err) {
      // 409 QUOTE_CHANGED: prices moved since this quote — refresh it so staff confirm the new total before resubmitting.
      if (err instanceof ApiError && (err.details as { code?: string } | undefined)?.code === "QUOTE_CHANGED") void refetchQuote();
      // The fields were changed in Settings while this form was open: show them as they are now.
      if (err instanceof ApiError && (err.details as { code?: string } | undefined)?.code === "FIELD_INVALID") void queryClient.invalidateQueries({ queryKey: OWN_FIELDS_KEY });
      if (err instanceof ApiError && (err.details as { code?: string } | undefined)?.code === "PART_MISSING") void queryClient.invalidateQueries({ queryKey: ["settings"] });
      setSubmitError(err instanceof ApiError ? err.message : "Could not create order");
    }
  }

  return (
    <div>
      {embedded ? (
        <div className="sticky top-0 z-raised -mx-4 mb-4 flex items-center gap-3 border-b border-line-subtle bg-canvas px-4 py-2.5">
          <button type="button" onClick={embedded.onClose} aria-label="Back to the call" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/[0.05] text-fg hover:bg-accent/[0.08]">
            <X size={20} />
          </button>
          <h2 className="text-lg font-semibold tracking-tight text-fg">Make the order</h2>
        </div>
      ) : (
        <PageHeader
          title="New order"
          description="For phone, Facebook or walk-in orders — stock and pricing sync the same way a storefront checkout does."
          action={<BackLink href={returnTo ?? backHref} label={returnTo ? "Back to calling" : "Back to Orders"} />}
        />
      )}

      {conversationId && (
        <Alert variant="info" title="From an Inbox chat" className="mb-5">
          {chatName ? `${chatName}'s` : "The"} name{chatPhone ? " and number are" : " is"} filled in. The order will be linked to the chat, and the chat will show it.
        </Alert>
      )}

      {leadId && (
        <Alert variant="info" title="From an incomplete order" className="mb-5">
          {leadName ? `${leadName}'s` : "The shopper's"} details and bag are filled in — check the sizes and address with them. Saving closes the incomplete order as ordered.
        </Alert>
      )}

      {leadRisk && (
        <Alert variant="warning" title="Risky number — confirm before you send" className="mb-5">
          {[
            leadRisk.deliveryScore?.successRate != null && `The courier delivered only ${Math.round(leadRisk.deliveryScore.successRate)}% of this phone's parcels`,
            leadRisk.deliveryScore && leadRisk.deliveryScore.fraudReports > 0 && `${leadRisk.deliveryScore.fraudReports} fraud report${leadRisk.deliveryScore.fraudReports === 1 ? "" : "s"}`,
            leadRisk.history.returned + leadRisk.history.cancelled > 0 && `here: ${leadRisk.history.returned} returned, ${leadRisk.history.cancelled} cancelled of ${leadRisk.earlierOrders}`,
          ]
            .filter(Boolean)
            .join(" · ")}
          . Confirm the order on the call, and consider taking the delivery charge in advance.
        </Alert>
      )}

      {perms.ready && !perms.manage && (
        <Alert variant="warning" title="You can't create orders" className="mb-5">
          Creating orders needs the orders.manage permission — ask an owner to grant it.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px] lg:gap-8 max-sm:gap-4">
        <form id={formId} onSubmit={handleSubmit(onSubmit, () => setSubmitError(null))} className="space-y-5 lg:order-1">
          {inOrder(form.cards, {
          customer: (
          <div className="ui-card p-5">
            <div className="mb-4 flex min-h-9 items-center gap-2.5">
              <User size={16} className="text-fg-subtle" />
              <h2 className="ui-heading"><UiText>Customer</UiText></h2>
              {!linkedCustomerName && !finding && (
                <Button type="button" variant="ghost" size="sm" className="-mr-2 ml-auto" onClick={() => setFinding(true)}>
                  <Search size={14} aria-hidden="true" /> Find by name
                </Button>
              )}
            </div>

            {linkedCustomerName ? (
              <div className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-success-line bg-success-soft px-3 py-2 text-sm">
                <span className="flex items-center gap-1.5 text-success-fg">
                  <CheckCircle2 size={14} /> Linked to existing customer — {linkedCustomerName}
                </span>
                <button
                  type="button"
                  onClick={unlinkCustomer}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-fg-subtle hover:bg-accent/[0.05] hover:text-fg"
                  aria-label="Unlink customer"
                >
                  <X size={14} />
                </button>
              </div>
            ) : finding ? (
              <div className="relative mb-4">
                <Label htmlFor="customerSearch">Find a customer</Label>
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle" />
                  <Input
                    id="customerSearch"
                    autoFocus
                    placeholder={t("Name, phone or email")}
                    value={customerQuery}
                    onChange={(e) => setCustomerQuery(e.target.value)}
                    className="pl-8"
                  />
                </div>
                {customerResults.length > 0 && (
                  <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-line bg-surface shadow-lg">
                    {customerResults.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => pickCustomer(c)}
                        className="flex w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-surface-muted"
                      >
                        <span className="font-medium text-fg">{c.name}</span>
                        <span className="text-xs text-fg-subtle">
                          {c.phone ?? "—"} {c.email ? `· ${c.email}` : ""}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="customerPhone">Phone</Label>
                <Input
                  id="customerPhone"
                  inputMode="tel"
                  autoComplete="off"
                  placeholder="01XXXXXXXXX"
                  aria-invalid={!!errors.customerPhone}
                  {...register("customerPhone", { onBlur: (e) => tidyPhone(e.target.value) })}
                  onPaste={(e) => {
                    const el = e.currentTarget;
                    requestAnimationFrame(() => tidyPhone(el.value));
                  }}
                />
                {errors.customerPhone && <p className="ui-field-error">{errors.customerPhone.message}</p>}
                <PhoneReadback value={customerPhone} onUseSuggestion={(v) => setValue("customerPhone", v, { shouldValidate: true })} />
              </div>
              <div>
                <Label htmlFor="customerName">Full name</Label>
                <Input
                  id="customerName"
                  autoComplete="off"
                  autoCapitalize="words"
                  aria-invalid={!!errors.customerName}
                  {...register("customerName")}
                />
                {errors.customerName && <p className="ui-field-error">{errors.customerName.message}</p>}
              </div>
              {/* The number's Steadfast record and its history here, across the row (empty until the number is complete). */}
              <div className="-mt-2 empty:hidden sm:col-span-2">
                {perms.manage && perms.courierConfigured && <PhoneCourierCheck phone={customerPhone ?? ""} history={phoneHistory} />}
                <PhoneHistoryCard
                  phone={customerPhone ?? ""}
                  onHistory={setPhoneHistory}
                  onRepeat={items.length === 0 ? repeatLastOrder : undefined}
                  customerId={customerId}
                  isFormEmpty={() => {
                    const v = getValues();
                    // A name put in by linking a customer still counts as blank — the address is what is missing.
                    const nameBlank = !v.customerName?.trim() || (!!customerId && v.customerName === linkedCustomerName);
                    return nameBlank && !v.shippingDistrict && !v.shippingArea && !v.shippingAddressLine?.trim();
                  }}
                  onUse={(a) => {
                    // A linked customer keeps their account name; otherwise the name the parcel last went under.
                    if (!customerId || !getValues("customerName")?.trim()) setValue("customerName", a.customerName, { shouldValidate: true });
                    pickPlace({ district: a.shippingDistrict, area: a.shippingArea });
                    setValue("shippingAddressLine", a.shippingAddressLine, { shouldValidate: true });
                  }}
                />
              </div>
              <div className={cn("sm:col-span-2", !showEmail && "hidden")}>
                <Label htmlFor="customerEmail">{partLabel("email", "Email", "Email (optional)")}</Label>
                <Input id="customerEmail" type="email" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} {...register("customerEmail")} />
                {errors.customerEmail ? <p className="ui-field-error">{errors.customerEmail.message}</p> : partError("email")}
              </div>
            </div>
            {!showEmail && form.parts.email === "button" && <AddButton label="Add an email" onClick={() => reveal("email", "customerEmail")} />}
          </div>
          ),
          address: (
          <div className="ui-card p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <MapPin size={16} className="text-fg-subtle" />
              <h2 className="ui-heading"><UiText>Delivery address</UiText></h2>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Label htmlFor="shippingAddressLine">Address</Label>
                <Textarea
                  id="shippingAddressLine"
                  autoComplete="off"
                  rows={2}
                  placeholder={t("House, road, area, thana, district — Bangla or English")}
                  aria-invalid={!!errors.shippingAddressLine}
                  aria-describedby="shippingAddressLine-hint"
                  {...register("shippingAddressLine")}
                />
                {errors.shippingAddressLine ? (
                  <p className="ui-field-error">{errors.shippingAddressLine.message}</p>
                ) : (
                  <p id="shippingAddressLine-hint" className="ui-field-hint">
                    <UiText>Write the thana and district in it and they fill in below.</UiText>
                  </p>
                )}
              </div>
              <DistrictAreaFields
                idPrefix="shipping"
                value={{ district: shippingDistrict, area: shippingArea }}
                onChange={pickPlace}
                errors={{ district: errors.shippingDistrict?.message, area: errors.shippingArea?.message }}
              />
              <PlaceReadout read={placeRead} onPick={pickPlace} />
              {showHeardFrom && (
              <div className="sm:col-span-2">
                <Label htmlFor="heardFrom">{partLabel("heardFrom", "Where did they see us?", "Where did they see us? (optional)")}</Label>
                <Select id="heardFrom" value={heardFrom} onChange={(e) => setHeardFrom(isOrderHeardFrom(e.target.value) ? e.target.value : "")}>
                  <option value=""><UiText>Not asked</UiText></option>
                  {ORDER_HEARD_FROM.map((v) => (
                    <option key={v} value={v}>
                      {ORDER_HEARD_FROM_LABELS[v]}
                    </option>
                  ))}
                </Select>
                {partError("heardFrom") ?? <p className="ui-field-hint"><UiText>Ask the customer — it shows which ads bring phone and chat orders.</UiText></p>}
              </div>
              )}
              <div className={cn("sm:col-span-2", !showNotes && "hidden")}>
                <Label htmlFor="notes">{partLabel("notes", "Order notes", "Order notes (optional)")}</Label>
                <Textarea id="notes" rows={2} aria-invalid={!!errors.notes} {...register("notes")} />
                {errors.notes ? <p className="ui-field-error">{errors.notes.message}</p> : partError("notes")}
              </div>
            </div>
            {!showHeardFrom && form.parts.heardFrom === "button" && <AddButton label="Where did they see us?" onClick={() => reveal("heardFrom", "heardFrom")} />}
            {!showNotes && form.parts.notes === "button" && <AddButton label="Add a note" onClick={() => reveal("notes", "notes")} />}
          </div>
          ),
          own: <NewOrderFields fields={askedFields} typed={ownTyped} tried={submitCount > 0} onChange={(id, v) => setOwnTyped((t) => ({ ...t, [id]: v }))} />,
          items: (
          <div className="ui-card p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <Package size={16} className="text-fg-subtle" />
              <h2 className="ui-heading"><UiText>Items</UiText></h2>
            </div>

            <div className="relative mb-4">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle" />
              <Input
                aria-label="Search products to add"
                placeholder={t("Product name or SKU")}
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                className="pl-8"
              />
              {productResults.length > 0 && (
                <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-line bg-surface shadow-lg">
                  {productResults.map((p) => (
                    <div key={p.id} className="border-b border-line-subtle last:border-b-0">
                      <button
                        type="button"
                        onClick={() => setExpandedProductId((id) => (id === p.id ? null : p.id))}
                        className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-surface-muted"
                      >
                        <span className="font-medium text-fg">{p.name}</span>
                        <span className="text-xs text-fg-subtle">
                          {formatPrice(productDisplayPrice(p).price)}
                        </span>
                      </button>
                      {expandedProductId === p.id && (
                        <div className="space-y-1 bg-surface-muted/60 px-3 py-2">
                          {p.variants.map((v) => {
                            const price = variantDisplayPrice(p, v.id).price;
                            const sellable = isAvailable(p.trackInventory, sellableStock(v));
                            return (
                              <button
                                key={v.id}
                                type="button"
                                disabled={!sellable}
                                onClick={() => addVariant(p, v)}
                                className={cn(
                                  "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                                  !sellable ? "cursor-not-allowed text-line-strong" : "text-fg-muted hover:bg-surface-hover",
                                )}
                              >
                                <span>
                                  {formatVariantLabel(v.sizeLabel ?? v.size, v.color)}{" "}
                                  <span className="text-fg-subtle">
                                    — {stockNote(p.trackInventory, v, sellable)}
                                  </span>
                                </span>
                                <span className="font-medium">{formatPrice(price)}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {repeatMissing.length > 0 && (
              <Alert variant="warning" title="Not everything from the last order is there" className="mb-4">
                {repeatMissing.map((m) => m.charAt(0).toUpperCase() + m.slice(1)).join(". ")}.
              </Alert>
            )}

            {items.length === 0 ? (
              <p className="rounded-lg border border-dashed border-line py-6 text-center text-sm text-fg-subtle max-sm:py-5">
                <UiText>No items added yet — search a product above.</UiText>
              </p>
            ) : (
              <div className="space-y-2">
                {items.map((item) => (
                  <div
                    key={item.variantId}
                    className="ui-inset flex items-center justify-between gap-3 px-3 py-2 max-sm:flex-wrap max-sm:gap-y-2"
                  >
                    {/* On a phone the name has the first line, the quantity and amount the second. */}
                    <div className="min-w-0 flex-1 max-sm:basis-[calc(100%-3rem)]">
                      <p className="line-clamp-2 break-words text-sm font-medium text-fg">{item.productName}</p>
                      <p className="text-xs text-fg-subtle">
                        {formatVariantLabel(item.size, item.color)}
                      </p>
                    </div>
                    <Input
                      type="number"
                      aria-label={`Quantity of ${item.productName}`}
                      min={1}
                      max={item.maxQuantity}
                      value={item.quantity}
                      onChange={(e) => updateQuantity(item.variantId, Number(e.target.value) || 1)}
                      className="h-8 w-16 text-center max-sm:order-1"
                    />
                    <span className="w-20 shrink-0 text-right text-sm font-medium text-fg max-sm:order-1">
                      {money(quoteLineAmount(quote, item.variantId))}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeItem(item.variantId)}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-fg-subtle hover:bg-danger-soft hover:text-danger-fg"
                      aria-label={`Remove ${item.productName}`}
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {items.length > 0 && <StaffSizeCheck lines={items} onSwap={swapSize} onAssist={setSizeAssist} />}
          </div>
          ),
          })}
        </form>

        {/* Summary */}
        <aside className="h-fit space-y-4 lg:sticky lg:top-24 lg:order-2">
          <div className="ui-card space-y-4 p-5">
            <h2 className="ui-heading"><UiText>Order summary</UiText></h2>

            <div className="space-y-2 text-sm">
              {items.length === 0 && <p className="text-fg-subtle"><UiText>No items yet</UiText></p>}
              {items.map((item) => (
                <div key={item.variantId} className="flex justify-between text-fg-muted">
                  <span className="truncate pr-2">
                    {item.productName} × {item.quantity}
                  </span>
                  <span className="shrink-0">{money(quoteLineAmount(quote, item.variantId))}</span>
                </div>
              ))}
            </div>

            {isShown("coupon") ? (
            <div>
              <div className="flex gap-2">
                <Input
                  id="couponCode"
                  aria-label="Coupon code"
                  placeholder={t("Coupon code")}
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value)}
                  className="h-9"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleApplyCoupon}
                  disabled={couponChecking || items.length === 0}
                >
                  Apply
                </Button>
              </div>
              {couponError && <p className="ui-field-error">{couponError}</p>}
              {quote?.coupon && <p className="mt-1 text-xs text-success-fg">Coupon &ldquo;{quote.coupon.code}&rdquo; applied</p>}
            </div>
            ) : form.parts.coupon === "button" && (
              <AddButton label="Add a coupon" onClick={() => reveal("coupon", "couponCode")} className="-mt-2" />
            )}

            <div className="space-y-1.5 border-t border-line-subtle pt-4 text-sm">
              <div className="flex justify-between text-fg-muted">
                <span><UiText>Subtotal</UiText></span>
                <span>{items.length === 0 ? formatPrice(0) : money(quote?.subtotal)}</span>
              </div>
              {quote && quote.bundleDiscount > 0 && (
                <div className="flex justify-between text-success-fg">
                  <span><UiText>Bundle discount</UiText></span>
                  <span>−{formatPrice(quote.bundleDiscount)}</span>
                </div>
              )}
              {quote && quote.couponDiscount > 0 && (
                <div className="flex justify-between text-success-fg">
                  <span><UiText>Coupon discount</UiText></span>
                  <span>−{formatPrice(quote.couponDiscount)}</span>
                </div>
              )}
              <div className="flex justify-between text-fg-muted">
                <span><UiText>Shipping</UiText>{quote?.shipping.resolved ? ` (${quote.shipping.zoneName})` : ""}</span>
                <span>
                  {!quote?.shipping.resolved
                    ? t("Select district")
                    : quote.shipping.waived
                      ? "Free"
                      : formatPrice(quote.shipping.charged)}
                </span>
              </div>
              {quote && quote.tax.addedToTotal > 0 && (
                <div className="flex justify-between text-fg-muted">
                  <span>VAT ({quote.tax.ratePct}%)</span>
                  <span>{formatPrice(quote.tax.addedToTotal)}</span>
                </div>
              )}
              {ownTotal && waivedHere > 0 && (
                <div className="flex justify-between text-success-fg">
                  <span><UiText>{inShop ? "No delivery (shop sale)" : "Free delivery"}</UiText></span>
                  <span>−{formatPrice(waivedHere)}</span>
                </div>
              )}
              {staffPricing && agreedDiff !== 0 && (
                <div className={cn("flex justify-between", agreedDiff < 0 ? "text-success-fg" : "text-fg-muted")} data-testid="agreed-diff">
                  <span>{agreedDiff < 0 ? "Agreed discount" : "Agreed extra"}</span>
                  <span>
                    {agreedDiff < 0 ? "−" : "+"}
                    {formatPrice(Math.abs(agreedDiff))}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-line-subtle pt-1.5 text-base text-fg">
                <span><UiText>Total</UiText></span>
                <span className="font-medium" data-testid="order-total">{items.length === 0 ? formatPrice(0) : ownTotal ? formatPrice(finalTotal) : money(quote?.total)}</span>
              </div>
              {quote?.warnings
                .filter((w) => w.code !== "ADDRESS_REQUIRED" && w.code !== "NO_SHIPPING_ZONE")
                .map((w, i) => (
                  <p key={i} className="text-xs text-danger-fg">
                    {w.message}
                  </p>
                ))}
            </div>

            {perms.adjustPrice && form.parts.price !== "hide" && items.length > 0 && (
              <div className="space-y-3 border-t border-line-subtle pt-4" data-testid="staff-pricing">
                <p className="text-sm font-medium text-fg">{inShop ? "Price agreed in the shop" : "Price agreed on the call"}</p>
                {!inShop && (
                  <label className="flex items-center gap-2 text-sm text-fg">
                    <Checkbox checked={freeDelivery} onChange={(e) => setFreeDelivery(e.target.checked)} data-testid="free-delivery" />
                    <UiText>Free delivery</UiText>
                  </label>
                )}
                <div>
                  <Label htmlFor="customerPays">Customer pays (optional)</Label>
                  <Input
                    id="customerPays"
                    inputMode="decimal"
                    placeholder={computedTotal ? String(computedTotal) : "Total"}
                    value={customerPays}
                    onChange={(e) => setCustomerPays(e.target.value.replace(/[^\d.]/g, ""))}
                    data-testid="customer-pays"
                  />
                  <p className="mt-1 text-xs text-fg-subtle">
                    {inShop ? "The cash taken, if it differs from the price." : "The order total becomes exactly this — the courier collects it."} <UiText>Leave empty to keep the price.</UiText>
                  </p>
                </div>
                {staffPricing && (
                  <div>
                    <Label htmlFor="pricingNote">Reason (optional)</Label>
                    <Input id="pricingNote" placeholder="e.g. regular customer" maxLength={300} value={pricingNote} onChange={(e) => setPricingNote(e.target.value)} />
                  </div>
                )}
              </div>
            )}

            {form.parts.shop !== "hide" && (
            <div className="space-y-3 border-t border-line-subtle pt-4" data-testid="shop-sale">
              <label className="flex items-start gap-2 text-sm text-fg">
                <Checkbox className="mt-0.5" checked={inShop} onChange={(e) => toggleInShop(e.target.checked)} data-testid="sold-in-shop" />
                <span>
                  <span className="flex items-center gap-1.5 font-medium text-fg">
                    <Store size={14} className="text-fg-subtle" aria-hidden />
                    <UiText>Sold in the shop</UiText>
                  </span>
                  <span className="mt-0.5 block text-xs text-fg-subtle"><UiText>Paid in cash and handed over now. No courier, no delivery charge.</UiText></span>
                </span>
              </label>
              {inShop && (
                <div className="space-y-1.5 pl-6">
                  <p id="cash-to-label" className="text-xs font-medium text-fg-muted">
                    <UiText>Where did the cash go?</UiText>
                  </p>
                  {canKeepCash ? (
                    <SegmentedControl
                      aria-label="Where did the cash go?"
                      value={cashTo}
                      onChange={setCashTo}
                      options={[
                        { value: "CASH", label: "Shop cash box", testId: "cash-to-box" },
                        { value: "OWNER", label: "Owner kept it", testId: "cash-to-owner" },
                      ]}
                    />
                  ) : (
                    <p className="text-sm text-fg"><UiText>Shop cash box</UiText></p>
                  )}
                  <p className="text-xs text-fg-subtle">
                    {cashTo === "OWNER" ? "Booked as sale money the owner took home (an owner drawing)." : "The cash box goes up by the total."}
                  </p>
                </div>
              )}
            </div>
            )}
            {!inShop && (
              <>
                <label className="flex items-center gap-2 border-t border-line-subtle pt-4 text-sm text-fg">
                  <Checkbox checked={confirmNow} onChange={(e) => setConfirmNow(e.target.checked)} />
                  <UiText>Customer confirmed on the call — create it Confirmed</UiText>
                </label>
                {form.parts.paid !== "hide" && (
                  <>
                    <label className="flex items-center gap-2 text-sm text-fg">
                      <Checkbox checked={markPaid} onChange={(e) => setMarkPaid(e.target.checked)} />
                      <UiText>Already paid (cash in hand / bKash / Nagad)</UiText>
                    </label>
                    <p className="text-xs text-fg-subtle">
                      <UiText>Payment method: Cash on Delivery. Leave unchecked to keep this order Unpaid until collected.</UiText>
                    </p>
                  </>
                )}
              </>
            )}
          </div>

          {/* After everything that changes the price or the payment, so nothing below it is missed on a phone. */}
          {problem && <p role="alert" className="text-sm text-danger-fg">{problem}</p>}

          {cashNotBooked ? (
            <Alert
              variant="warning"
              title={`${cashNotBooked.orderNumber} is sold and handed over, but its cash is not in the books`}
              action={
                <Button type="button" variant="outline" size="sm" onClick={() => router.push(`/admin/orders/${cashNotBooked.id}`)}>
                  Open the order
                </Button>
              }
            >
              {cashNotBooked.reason} Record the cash from the order&rsquo;s payments, or in Money.
            </Alert>
          ) : (
            <Button type="submit" form={formId} variant="primary" size="lg" className="w-full" disabled={isSubmitting || (perms.ready && !perms.manage)} data-testid="create-order">
              {isSubmitting
                ? inShop
                  ? "Recording the sale…"
                  : "Creating order…"
                : `${inShop ? "Record shop sale" : "Create order"}${items.length === 0 ? "" : ` — ${ownTotal ? formatPrice(finalTotal) : money(quote?.total)}`}`}
            </Button>
          )}
        </aside>
      </div>
    </div>
  );
}
