"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Banknote, Smartphone, Wallet } from "lucide-react";
import {
  checkoutSchema,
  BD_DIVISION_BY_DISTRICT,
  estimateDelivery,
  checkoutDistrict,
  zoneChoiceNeeded,
  type CheckoutInput,
  type QuoteDto,
  type QuoteRequestInput,
} from "@clothing-brand/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { StorefrontPage, StorefrontPageHeader } from "@/components/storefront/storefront-page";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { DeliveryPlaceField } from "@/components/storefront/delivery-place-field";
import { AltPhoneField } from "@/components/storefront/alt-phone-field";
import { DeliveryZoneChoice } from "@/components/storefront/delivery-zone-choice";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { Alert } from "@/components/ui/alert";
import { useCartStore } from "@/store/cart";
import { useExpressCheckoutStore } from "@/store/express-checkout";
import { formatPrice, formatDateShort } from "@/lib/format";
import { Money } from "@/components/ui/money";
import { createOrder } from "@/lib/api/orders";
import { getSessionId, trackFunnelEvent } from "@/lib/analytics";
import { useShippingInfoStep } from "@/hooks/use-shipping-info-step";
import { pixelAddPaymentInfo, pixelIdentify, pixelInitiateCheckout, type PixelLineItem } from "@/lib/pixels";
import { getQuote, getBestCouponQuote } from "@/lib/api/quote";
import { useQuote, quoteLineAmount } from "@/hooks/use-quote";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { getMyStoreCredit, listAddresses } from "@/lib/api/customers";
import { getSettings } from "@/lib/api/settings";
import { getActivePaymentMethods } from "@/lib/api/payment-methods";
import { useOptionalCustomer } from "@/hooks/use-current-customer";
import { ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { storeLayout } from "@/lib/theme-layout";
import { idempotencyKeyFor, settleIdempotencyKey } from "@/lib/idempotency";
import { resolveImageUrl } from "@/lib/image-url";
import { sessionSet } from "@/lib/safe-storage";
import { useLeadCapture } from "@/hooks/use-lead-capture";
import { usePhoneSplit } from "@/hooks/use-phone-split";
import { PhoneReadback } from "@/components/ui/phone-readback";
import { clearCheckoutPrefill, peekCheckoutPrefill } from "@/lib/checkout-prefill";
import { CheckoutLines } from "@/components/storefront/checkout-lines";
import { CartThumb } from "@/components/storefront/cart-thumb";
import { useHydrated } from "@/hooks/use-hydrated";

const checkoutFormSchema = checkoutSchema.omit({ items: true, couponCode: true });
type CheckoutFormValues = ReturnType<typeof checkoutFormSchema.parse>;

export default function CheckoutPage() {
  return (
    <Suspense>
      <CheckoutForm />
    </Suspense>
  );
}

// useSearchParams (read below, for the ?paymentError=1/?paymentCancelled=1 gateway-redirect notice)
// requires a Suspense boundary around its nearest client-component caller during static generation
// — split into an outer wrapper + this inner component rather than wrapping the whole tree lower
// down, same pattern as account/(auth)/login/page.tsx.
function CheckoutForm() {
  const hydrated = useHydrated();
  const router = useRouter();
  const searchParams = useSearchParams();
  const cartItems = useCartStore((s) => s.items);
  const clearCart = useCartStore((s) => s.clear);
  const updateQuantity = useCartStore((s) => s.updateQuantity);
  const removeItem = useCartStore((s) => s.removeItem);
  const setExpressItem = useExpressCheckoutStore((s) => s.setItem);
  const expressItem = useExpressCheckoutStore((s) => s.item);
  const clearExpressItem = useExpressCheckoutStore((s) => s.clear);
  const isExpress = expressItem !== null;
  const items = isExpress ? [expressItem] : cartItems;
  // Ad-pixel line items — a marketing signal from the cart's add-time display prices, never a charged amount
  // (PRICING_INVARIANTS §9); every total on this page comes from the server quote.
  const pixelItems = (): PixelLineItem[] => items.map((i) => ({ id: i.variantId, name: i.productName, quantity: i.quantity, price: i.price }));

  // A "Buy Now" express item is meant to be one-shot. It's cleared explicitly on successful order
  // below, and the cart page clears any leftover one when the shopper visits their full cart —
  // deliberately NOT a "clear on unmount" effect here: that pattern fires immediately on mount too
  // under React 18 Strict Mode's dev-only double-invoke (mount → cleanup → mount), which wiped the
  // item out right after "Buy Now" set it, making checkout look like an empty cart every time.
  const [mounted, setMounted] = useState(false);
  // Inside / outside Dhaka, when the address names no place and it changes the delivery charge (DeliveryZoneChoice).
  const [zoneKey, setZoneKey] = useState("");
  const [zoneError, setZoneError] = useState<string | null>(null);
  useEffect(() => setMounted(true), []);

  // Waits for `mounted` so the persisted cart has rehydrated. pixelInitiateCheckout dedupes per cart
  // contents per tab session itself, so a refresh or a coupon re-render of the same checkout
  // doesn't count as a new one.
  useEffect(() => {
    if (!mounted || items.length === 0) return;
    pixelInitiateCheckout(pixelItems());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, items.length]);
  // The store's own funnel count of the same moment, once per visit to this page. Until 2026-12-20 only the product
  // page's order sheet and the landing form recorded it, so an order started here was missing from "checkout started".
  const startRecorded = useRef(false);
  useEffect(() => {
    if (!mounted || items.length === 0 || startRecorded.current) return;
    startRecorded.current = true;
    trackFunnelEvent("CHECKOUT_STARTED", { productId: items[0]?.productId, variantId: items[0]?.variantId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, items.length]);

  const [couponInput, setCouponInput] = useState("");
  // The applied coupon is just a code — its effect is whatever the server quote says it is.
  const [couponCode, setCouponCode] = useState<string | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponChecking, setCouponChecking] = useState(false);
  // The best coupon the shopper qualifies for is applied for them (server-evaluated), once: removing it, or entering a code
  // of their own, stops that for the rest of this checkout.
  const [autoApplied, setAutoApplied] = useState(false);
  const [couponDeclined, setCouponDeclined] = useState(false);

  const [submitError, setSubmitError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [paymentReceived, setPaymentReceived] = useState(false);

  // A failed/cancelled gateway redirect (payment.controller.ts) lands the shopper back here with
  // ?paymentError=1 / ?paymentCancelled=1 — read once on mount (not kept live against
  // searchParams) so the toast doesn't refire on a re-render triggered by something unrelated. No
  // Order was ever created for that attempt (see order.controller.ts's create) and the cart is
  // untouched, so there's nothing to show beyond the notice itself — the shopper can just retry.
  useEffect(() => {
    // The gateway took the money but the order could not be written at once (payment.controller.ts's epsSuccess): the
    // order is created by itself within minutes, so the one thing the shopper must not do is pay again.
    if (searchParams.get("paymentReceived")) setPaymentReceived(true);
    else if (searchParams.get("paymentError")) toast.error("Payment Failed. Please try again.");
    else if (searchParams.get("paymentCancelled")) toast.error("Payment Cancelled. Your cart is unchanged — feel free to retry.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data: settingsData } = useQuery({ queryKey: ["settings"], queryFn: getSettings, staleTime: 5 * 60 * 1000 });
  const { data: paymentMethodsData } = useQuery({
    queryKey: ["payment-methods-active"],
    queryFn: getActivePaymentMethods,
    staleTime: 5 * 60 * 1000,
  });
  const paymentMethods = paymentMethodsData?.methods ?? [];

  const { data: customerData } = useOptionalCustomer();
  const customer = customerData?.customer;
  const { data: addressData } = useQuery({
    queryKey: ["my-addresses"],
    queryFn: listAddresses,
    enabled: Boolean(customer),
  });
  // Store balance (docs/ORDER_ADJUSTMENTS.md §6, §18): shown to signed-in customers, used only when they choose to. The
  // server decides the amount (min(balance, total) under a lock) — the figures here only preview it.
  const { data: storeCreditData } = useQuery({ queryKey: ["my-store-credit"], queryFn: getMyStoreCredit, enabled: Boolean(customer) });
  const storeBalance = storeCreditData?.storeCredit.balance ?? 0;
  const [useStoreCredit, setUseStoreCredit] = useState(false);

  // Details a resume link left (incomplete orders, docs/INCOMPLETE_ORDERS.md) — read once, on the client.
  const [prefill] = useState(peekCheckoutPrefill);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    getValues,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<CheckoutFormValues>({
    resolver: zodResolver(checkoutFormSchema),
    defaultValues: {
      // Left unselected so the shopper has to actively pick one, instead of quietly submitting
      // under COD because they never looked at the radios.
      paymentMethod: "" as CheckoutFormValues["paymentMethod"],
      shippingDivision: "" as CheckoutFormValues["shippingDivision"],
      shippingDistrict: "",
      shippingArea: "",
      ...(prefill ?? {}),
      // The division follows the district (the effect below), so a prefilled district needs its division too.
      ...(prefill?.shippingDistrict ? { shippingDivision: (BD_DIVISION_BY_DISTRICT[prefill.shippingDistrict] ?? "") as CheckoutFormValues["shippingDivision"] } : {}),
    },
  });

  // COD/SSLCommerz default true so the form isn't stuck showing neither option before settings
  // load; EPS-PG defaults false to match its own server-side default (off until an admin configures
  // credentials and flips epsPaymentEnabled on).
  const codEnabled = settingsData?.settings.codEnabled ?? true;
  // Phase 12 D-4: and only when this deployment can actually use the gateway (onlineGateways, booleans from the API).
  const onlinePaymentEnabled = (settingsData?.settings.onlinePaymentEnabled ?? true) && (settingsData?.settings.onlineGateways?.SSLCOMMERZ ?? true);
  const epsPaymentEnabled = (settingsData?.settings.epsPaymentEnabled ?? false) && (settingsData?.settings.onlineGateways?.EPS_PG ?? true);
  const anyPaymentMethodEnabled = codEnabled || onlinePaymentEnabled || epsPaymentEnabled;
  const paymentMethod = watch("paymentMethod");
  const customerPhoneValue = watch("customerPhone");
  const phoneSplit = usePhoneSplit({
    getAlt: () => getValues("altPhone"),
    setPhone: (v) => setValue("customerPhone", v, { shouldValidate: true }),
    setAlt: (v) => setValue("altPhone", v, { shouldValidate: true }),
  });
  const customerPhoneField = register("customerPhone", { onBlur: (e) => phoneSplit.onPhoneBlur(e.target.value) });

  // If the shopper had already picked a method and it gets turned off underneath them, fall back to
  // whichever method is still enabled. Doesn't fire for the initial unselected state — the shopper
  // is meant to pick one themselves, not have COD (or whatever's first) silently chosen for them.
  useEffect(() => {
    if (!paymentMethod) return;
    const enabledByMethod = { COD: codEnabled, SSLCOMMERZ: onlinePaymentEnabled, EPS_PG: epsPaymentEnabled } as const;
    if (enabledByMethod[paymentMethod]) return;
    const fallback = (Object.keys(enabledByMethod) as Array<keyof typeof enabledByMethod>).find((m) => enabledByMethod[m]);
    if (fallback) setValue("paymentMethod", fallback);
  }, [codEnabled, onlinePaymentEnabled, epsPaymentEnabled, paymentMethod, setValue]);

  // With exactly one way to pay there is nothing to choose: tick it once settings are known, so a COD-only store doesn't
  // make every shopper tap the only option (or fail validation for not tapping it). Several methods still wait for the
  // shopper's own pick, as above.
  const settingsLoaded = Boolean(settingsData);
  useEffect(() => {
    if (!settingsLoaded || paymentMethod) return;
    const enabled = ([["COD", codEnabled], ["SSLCOMMERZ", onlinePaymentEnabled], ["EPS_PG", epsPaymentEnabled]] as const).filter(([, on]) => on);
    // Most shoppers pay cash on delivery: it starts ticked when offered (critique 2026-11-25); a lone method is ticked too.
    const start = codEnabled ? "COD" : enabled.length === 1 ? enabled[0]![0] : null;
    if (start) setValue("paymentMethod", start, { shouldValidate: false });
  }, [settingsLoaded, codEnabled, onlinePaymentEnabled, epsPaymentEnabled, paymentMethod, setValue]);

  // A resume link from the shop (incomplete orders) brought back what the shopper typed: it seeded the form's
  // defaults above; now it's used, drop it so a later visit starts empty.
  useEffect(() => {
    if (prefill) clearCheckoutPrefill();
  }, [prefill]);

  const shippingDistrict = watch("shippingDistrict");
  const shippingArea = watch("shippingArea");
  // Incomplete orders (docs/INCOMPLETE_ORDERS.md): once the phone is valid, the form and bag are saved so the shop can
  // call if no order follows. A placed order closes it on the server.
  useLeadCapture(
    {
      phone: watch("customerPhone"),
      name: watch("customerName"),
      email: watch("customerEmail"),
      shippingDistrict,
      shippingArea,
      shippingAddressLine: watch("shippingAddressLine"),
    },
    items,
    "CHECKOUT",
    { enabled: mounted },
  );
  // Division is derived from the chosen district rather than picked separately; the shipping zone (and fee) is
  // resolved by the server quote from the address.
  useEffect(() => {
    setValue("shippingDivision", (BD_DIVISION_BY_DISTRICT[shippingDistrict] ?? "") as CheckoutFormValues["shippingDivision"]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shippingDistrict]);

  // District and thana are optional (owner 2026-11-24): without a pick the district is read from the address (after a
  // pause in typing), else the default delivery charge applies. The server prices the same way, so what shows is charged.
  const addressLine = useDebouncedValue(watch("shippingAddressLine") ?? "", 400);
  const place = checkoutDistrict({ shippingDistrict, shippingAddressLine: addressLine });
  useShippingInfoStep(addressLine, { productId: items[0]?.productId, variantId: items[0]?.variantId }, mounted && items.length > 0);

  // The canonical server quote for exactly what will be submitted: items, applied coupon, address. Every amount on
  // this page comes from it; the page never adds, discounts or ships anything itself (PRICING_INVARIANTS §7).
  const shippingDivision = watch("shippingDivision");
  const lineItems = items.map((i) => ({ variantId: i.variantId, quantity: i.quantity }));
  const baseRequest: QuoteRequestInput = {
    items: lineItems,
    shippingDivision: (shippingDistrict ? shippingDivision : place.division) || undefined,
    shippingDistrict: place.district || undefined,
    unknownUsesDefault: true,
    shippingZoneKey: place.unknown && zoneKey ? zoneKey : undefined,
  };
  const quoteRequest: QuoteRequestInput = { ...baseRequest, couponCode: couponCode ?? undefined };
  const { data: quote, refetch: refetchQuote } = useQuote(mounted ? quoteRequest : null);

  useEffect(() => {
    if (!customer) return;
    reset((current) => ({
      ...current,
      customerName: customer.name,
      customerEmail: customer.email,
      customerPhone: customer.phone ?? current.customerPhone,
    }));
    // Only re-run when the logged-in customer identity changes, not on every form edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer?.id]);

  function handleUseSavedAddress(addressId: string) {
    const address = addressData?.addresses.find((a) => a.id === addressId);
    if (!address) return;
    setValue("customerName", address.fullName);
    setValue("customerPhone", address.phone);
    // shippingDivision is re-derived from the district by the effect above once it changes.
    setValue("shippingDistrict", address.district);
    setValue("shippingArea", address.area);
    setValue("shippingAddressLine", address.addressLine);
  }

  // Auto-fill: pre-select the customer's default saved address instead of requiring a manual pick.
  useEffect(() => {
    if (!addressData || selectedAddressId) return;
    const defaultAddress = addressData.addresses.find((a) => a.isDefault);
    if (defaultAddress) {
      handleUseSavedAddress(defaultAddress.id);
      setSelectedAddressId(defaultAddress.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addressData]);

  // Applies the best coupon the shopper already qualifies for (server-evaluated), so nobody pays more for not knowing a
  // code. The best quote seeds the quote cache, so the totals switch over without a second request.
  const itemsKey = JSON.stringify(lineItems);
  useEffect(() => {
    if (!mounted || items.length === 0 || couponCode || couponDeclined) return;
    let cancelled = false;
    getBestCouponQuote(baseRequest)
      .then(({ quote: best }) => {
        if (cancelled || !best?.coupon) return;
        queryClient.setQueryData(["quote", { ...baseRequest, couponCode: best.coupon.code }], best);
        setCouponCode(best.coupon.code);
        setCouponInput(best.coupon.code);
        setCouponError(null);
        setAutoApplied(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, itemsKey, couponCode, couponDeclined, shippingDistrict]);

  // A coupon applied for the shopper that no longer applies (the bag changed) is let go quietly, so the search can run
  // again for the new bag.
  useEffect(() => {
    if (autoApplied && quote && !quote.coupon) {
      setAutoApplied(false);
      setCouponCode(null);
      setCouponInput("");
    }
  }, [autoApplied, quote]);

  function handleRemoveCoupon() {
    setCouponCode(null);
    setCouponInput("");
    setCouponError(null);
    setAutoApplied(false);
    setCouponDeclined(true);
  }

  // Applying a coupon = asking the server to re-quote with it; the quote either applies it or says why not.
  async function handleApplyCoupon() {
    const code = couponInput.trim();
    if (!code) return;
    setCouponChecking(true);
    setCouponError(null);
    try {
      const { quote: withCoupon } = await getQuote({ ...baseRequest, couponCode: code });
      if (withCoupon.coupon) {
        setAutoApplied(false);
        setCouponDeclined(true);
        queryClient.setQueryData(["quote", { ...baseRequest, couponCode: withCoupon.coupon.code }], withCoupon);
        setCouponCode(withCoupon.coupon.code);
      } else {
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

  // Every problem in one pass: the delivery-area choice is flagged with the field errors, not after them.
  function onInvalid() {
    if (zoneNeeded && !zoneKey && addressLine.trim().length >= 4) setZoneError("Choose inside or outside Dhaka — the delivery charge depends on it.");
  }

  async function onSubmit(values: CheckoutFormValues) {
    setSubmitError(null);
    const at = checkoutDistrict(values);
    if (at.unknown && zoneNeeded && !zoneKey) {
      setZoneError("Choose inside or outside Dhaka — the delivery charge depends on it.");
      document.getElementById("deliveryZone")?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    const payload: CheckoutInput = {
      ...values,
      shippingDistrict: at.district,
      shippingDivision: (values.shippingDistrict ? values.shippingDivision : at.division) as CheckoutInput["shippingDivision"],
      couponCode: couponCode ?? undefined,
      shippingZoneKey: at.unknown && zoneKey ? zoneKey : undefined,
      items: lineItems,
      sessionId: getSessionId() || undefined,
      // The quote the shopper is looking at — the server refuses the order (409 QUOTE_CHANGED) if its price moved.
      quoteToken: quote?.token,
      useStoreCredit: useStoreCredit && storeBalance > 0 ? true : undefined,
    };

    try {
      // Same checkout again (double submit, retry after a timeout) = same Idempotency-Key = the first order / payment attempt,
      // never a second one — enforced by a unique column, with or without Redis (Phase 9).
      const { order, gatewayUrl } = await createOrder(payload, idempotencyKeyFor("checkout", payload));
      settleIdempotencyKey("checkout");
      sessionSet("lastOrderPhone", values.customerPhone);
      // Only now that the server has accepted the checkout — a validation/stock error above never
      // gets here. Purchase is NOT fired here: it fires on the confirmation page once the backend
      // reports a real order (and server-side from the API), never from this optimistic step.
      pixelIdentify({
        email: values.customerEmail,
        phone: values.customerPhone,
        fullName: values.customerName,
        city: at.district || undefined,
        state: payload.shippingDivision || undefined,
      });
      pixelAddPaymentInfo(pixelItems(), values.paymentMethod);
      if (useStoreCredit) void queryClient.invalidateQueries({ queryKey: ["my-store-credit"] });
      if (gatewayUrl) {
        // No Order exists yet for this attempt — it's only created once the gateway confirms
        // success (order.controller.ts / payment.service.ts's settlePaymentSession). Cart is left
        // alone until then so a failed/cancelled payment can just be retried.
        window.location.href = gatewayUrl;
        return;
      }
      toast.success("Order placed!");
      if (isExpress) clearExpressItem();
      else clearCart();
      router.push(`/order-confirmation/${order!.orderNumber}`);
    } catch (err) {
      const details = err instanceof ApiError ? (err.details as { code?: string; quote?: QuoteDto } | undefined) : undefined;
      if (details?.code === "QUOTE_CHANGED") {
        // Prices moved between the quote and the order: show the new quote and let the shopper confirm again.
        if (details.quote) queryClient.setQueryData(["quote", quoteRequest], details.quote);
        else void refetchQuote();
        toast.error("Prices in your cart have changed — please review the updated total.");
      }
      setSubmitError(err instanceof ApiError ? err.message : "Could not place order, please try again");
    }
  }

  // Before the stored bag is read: the page frame and title, not a blank page.
  if (!mounted) {
    return (
      <StorefrontPage>
        <StorefrontPageHeader breadcrumb={[{ name: "Bag", href: "/cart" }, { name: "Checkout" }]} title="Checkout" />
      </StorefrontPage>
    );
  }

  if (items.length === 0) {
    return (
      <StorefrontPage>
        <StorefrontPageHeader breadcrumb={[{ name: "Bag", href: "/cart" }, { name: "Checkout" }]} title="Checkout" description="Your bag is empty — add something first, then come back here to order." />
        {paymentReceived && (
          <Alert variant="success" title="We received your payment" className="mb-6">
            Your order is being confirmed and will appear within a few minutes. Please do not pay again. We will call or message you to confirm it.
          </Alert>
        )}
        <Link href="/" className={buttonVariants({ variant: "primary", size: "lg" })}>
          Continue shopping
        </Link>
      </StorefrontPage>
    );
  }

  // Everything below is read straight off the server quote — no arithmetic here.
  const coupon = quote?.coupon ?? null;
  const couponDiscount = quote?.couponDiscount ?? 0;
  const bundleDiscount = quote?.bundleDiscount ?? 0;
  const shipping = quote?.shipping;
  const stickyPlaceOrder = storeLayout() === "tahafi";
  // Free delivery (or a known district) asks nothing; otherwise inside / outside Dhaka must be chosen.
  const zoneNeeded = place.unknown && zoneChoiceNeeded(quote?.zoneChoices);
  const zoneOpen = zoneNeeded && !zoneKey;
  // The choice itself waits until an address is being written — asked on an empty form it appeared and vanished as the
  // shopper typed a place name.
  const zoneAsked = zoneNeeded && addressLine.trim().length >= 4;
  // Until inside / outside Dhaka is chosen, totals leave delivery out rather than show a charge that may not apply.
  const shownTotal = quote ? (zoneOpen && shipping?.resolved ? quote.total - shipping.charged : quote.total) : undefined;
  // The district known, else the zone chosen (Inside Dhaka → Dhaka's 1–2 days).
  const deliveryEstimate = estimateDelivery(place.district || (quote?.zoneChoices?.find((c) => c.key === zoneKey)?.districts[0] ?? ""));
  const stockWarnings = (quote?.warnings ?? []).filter(
    (w) => w.code === "UNKNOWN_ITEM" || w.code === "UNAVAILABLE" || w.code === "INSUFFICIENT_STOCK" || w.code === "FLASH_LIMIT_PARTIAL",
  );
  const money = (value: number | undefined) => (value === undefined ? "…" : formatPrice(value));

  return (
    <StorefrontPage>
      <StorefrontPageHeader breadcrumb={[{ name: "Bag", href: "/cart" }, { name: "Checkout" }]} title="Checkout" description={isExpress ? "Buying 1 item — your bag is untouched." : undefined} />
      {paymentReceived && (
        <Alert variant="success" title="We received your payment" className="mb-6">
          Your order is being confirmed and will appear within a few minutes. Please do not pay again. We will call or message you to confirm it.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-12">
        {/* Mobile: the price is what a shopper wants to see before typing anything, so the summary
            renders first (collapsed, total visible) and the form follows. Desktop has room for both
            side by side, so it reverts to a sticky sidebar and the form leads. */}
        <aside className="order-1 h-fit lg:sticky lg:top-[calc(var(--sticky-top)+1.5rem)] lg:order-2">
          <div className="rounded-lg border border-ink-100 bg-cream-50">
            <button
              type="button"
              onClick={() => setSummaryOpen((v) => !v)}
              className="flex w-full items-center justify-between p-5 text-left lg:cursor-default"
            >
              <span className="font-display text-lg text-ink-900">
                Order Summary{" "}
                <span className="font-sans text-sm font-normal text-ink-400">
                  ({items.length} item{items.length > 1 ? "s" : ""})
                </span>
              </span>
              <span className="flex items-center gap-2 lg:hidden">
                {/* Closed on a phone, the summary still shows what is being bought. */}
                {!summaryOpen && (
                  <span className="flex -space-x-2" aria-hidden="true" data-testid="checkout-summary-thumbs">
                    {items.slice(0, 3).map((i) => (
                      <span key={i.variantId} className="relative h-8 w-8 overflow-hidden rounded-full border-2 border-cream-50 bg-ink-100">
                        <CartThumb imageUrl={i.imageUrl} alt="" sizes="32px" />
                      </span>
                    ))}
                  </span>
                )}
                <span className="text-right text-sm font-medium text-ink-900">
                  {money(shownTotal)}
                  {/* Delivery said out loud: "+ delivery" while unknown, "incl. delivery" once it is in the total. */}
                  <span className="block text-[0.6875rem] font-normal text-ink-400">
                    {zoneOpen ? "+ delivery" : shipping?.resolved && !shipping.waived && shipping.charged > 0 ? `incl. ${formatPrice(shipping.charged)} delivery` : shipping?.resolved && shipping.waived ? "free delivery" : ""}
                  </span>
                </span>
                <ChevronDown size={16} className={cn("text-ink-400 transition-transform duration-200", summaryOpen && "rotate-180")} />
              </span>
            </button>

            <div className={cn("space-y-4 px-5 pb-5", summaryOpen ? "block" : "hidden", "lg:block")}>
              <CheckoutLines
                items={items}
                lineAmount={(variantId) => quoteLineAmount(quote, variantId)}
                couponProductIds={coupon?.eligibleProductIds ?? []}
                onQuantity={(variantId, quantity) => {
                  if (isExpress) setExpressItem({ ...expressItem!, quantity: Math.max(1, Math.min(quantity, expressItem!.maxStock)) });
                  else updateQuantity(variantId, Math.max(1, quantity));
                }}
                onRemove={isExpress ? undefined : removeItem}
              />

              <div>
                <div className="flex gap-2">
                  <Input
                    placeholder="Coupon code"
                    aria-label="Coupon code"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value)}
                    className="h-9"
                  />
                  <Button type="button" variant="outline" size="sm" onClick={handleApplyCoupon} disabled={couponChecking}>
                    Apply
                  </Button>
                </div>
                {couponError && <p className="ui-field-error">{couponError}</p>}
                {coupon && (
                  <div
                    className="mt-2 flex items-start justify-between gap-3 rounded-lg bg-success-50 px-3 py-2 text-xs text-success-700"
                    data-testid="applied-coupon"
                  >
                    <p>
                      {autoApplied ? "Best coupon applied for you: " : "Coupon applied: "}
                      <span className="font-medium">{coupon.code}</span>
                      {coupon.freeShipping ? " · free shipping" : couponDiscount > 0 ? ` · you save ${formatPrice(couponDiscount)}` : ""}
                    </p>
                    <button type="button" onClick={handleRemoveCoupon} className="shrink-0 font-medium underline underline-offset-2 hover:text-ink-900">
                      Remove
                    </button>
                  </div>
                )}
                {quote?.bundle && <p className="mt-1 text-xs text-success-600">{quote.bundle.name} bundle discount applied</p>}
              </div>

              <div className="space-y-1.5 border-t border-ink-100 pt-4 text-sm">
                <div className="flex justify-between text-ink-600">
                  <span>Subtotal</span>
                  <span>{money(quote?.subtotal)}</span>
                </div>
                {couponDiscount > 0 && (
                  <div className="flex justify-between text-success-600">
                    <span>Coupon discount</span>
                    <span>−<Money value={couponDiscount} /></span>
                  </div>
                )}
                {bundleDiscount > 0 && (
                  <div className="flex justify-between text-success-600">
                    <span>Bundle discount</span>
                    <span>−<Money value={bundleDiscount} /></span>
                  </div>
                )}
                <div className="flex justify-between text-ink-600">
                  <span>Shipping{shipping?.resolved && !shipping.waived && !zoneOpen ? ` (${shipping.zoneName})` : ""}</span>
                  {zoneOpen ? (
                    <span className="text-ink-400">{zoneAsked ? "Choose inside or outside Dhaka" : "Added after your address"}</span>
                  ) : !shipping?.resolved ? (
                    <span className="text-ink-400">Select district</span>
                  ) : shipping.waived ? (
                    <span>
                      <span className="mr-1.5 text-fg-muted line-through"><Money value={shipping.fee} /></span>
                      <span className="font-medium text-success-600">{shipping.waivedReason === "FREE_DELIVERY" ? "Free delivery" : "Free"}</span>
                    </span>
                  ) : (
                    <span><Money value={shipping.charged} /></span>
                  )}
                </div>
                {quote && quote.tax.addedToTotal > 0 && (
                  <div className="flex justify-between text-ink-600">
                    <span>VAT ({quote.tax.ratePct}%)</span>
                    <span><Money value={quote.tax.addedToTotal} /></span>
                  </div>
                )}
                <p className="text-xs text-ink-400">
                  Estimated delivery: {formatDateShort(deliveryEstimate.minDate)} – {formatDateShort(deliveryEstimate.maxDate)}
                </p>
                <div className="flex justify-between border-t border-ink-100 pt-1.5 text-base text-ink-900">
                  <span>Total</span>
                  <span className="font-medium">
                    {money(shownTotal)}
                    {zoneOpen && <span className="font-normal text-ink-400"> + delivery</span>}
                  </span>
                </div>
                {quote && quote.tax.inclusive && quote.tax.taxAmount > 0 && (
                  <p className="text-xs text-ink-400">Includes VAT <Money value={quote.tax.taxAmount} /></p>
                )}
                {useStoreCredit && storeBalance > 0 && quote && (
                  <div className="space-y-1.5" data-testid="checkout-store-balance-summary">
                    <div className="flex justify-between text-success-600">
                      <span>Store balance</span>
                      <span>−<Money value={Math.min(storeBalance, quote.total)} /></span>
                    </div>
                    <div className="flex justify-between font-medium text-ink-900">
                      <span>To pay</span>
                      <span><Money value={Math.max(0, quote.total - storeBalance)} /></span>
                    </div>
                  </div>
                )}
                {stockWarnings.map((w, i) => (
                  <p key={i} className="text-xs text-danger-600">
                    {w.message}
                  </p>
                ))}
              </div>
            </div>
          </div>
        </aside>

        <form onSubmit={handleSubmit(onSubmit, onInvalid)} method="post" className="order-2 space-y-5 lg:order-1">
          <div className="rounded-lg border border-ink-100 bg-cream-50 p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink-900 text-xs font-medium text-cream-50">1</span>
              <h2 className="font-display text-lg text-ink-900">Contact information</h2>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="customerName">Full name</Label>
                <Input
                  id="customerName"
                  autoComplete="name"
                  aria-invalid={!!errors.customerName}
                  aria-describedby={errors.customerName ? "customerName-error" : undefined}
                  {...register("customerName")}
                />
                {errors.customerName && (
                  <p id="customerName-error" className="mt-1 text-xs text-danger-600">
                    {errors.customerName.message}
                  </p>
                )}
              </div>
              <div>
                <Label htmlFor="customerPhone">Phone</Label>
                <Input
                  id="customerPhone"
                  placeholder="01XXXXXXXXX"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  aria-invalid={!!errors.customerPhone}
                  aria-describedby={errors.customerPhone ? "customerPhone-error customerPhone-readback" : "customerPhone-hint customerPhone-readback"}
                  {...customerPhoneField}
                />
                <PhoneReadback
                  id="customerPhone-readback"
                  value={customerPhoneValue}
                  movedSecond={phoneSplit.movedSecond}
                  onUseSuggestion={(v) => setValue("customerPhone", v, { shouldValidate: true })}
                />
                {errors.customerPhone ? (
                  <p id="customerPhone-error" className="mt-1 text-xs text-danger-600">
                    {errors.customerPhone.message}
                  </p>
                ) : (
                  <p id="customerPhone-hint" className="mt-1 text-xs text-fg-muted">
                    We&apos;ll call this number to confirm your order. If checkout doesn&apos;t finish, we keep it for a few days to help.
                  </p>
                )}
                <AltPhoneField id="altPhone" lang="en" className="mt-2" error={errors.altPhone?.message} inputProps={register("altPhone")} forceOpen={phoneSplit.movedSecond} />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="customerEmail">Email (optional)</Label>
                <Input
                  id="customerEmail"
                  type="email"
                  autoComplete="email"
                  aria-invalid={!!errors.customerEmail}
                  aria-describedby={errors.customerEmail ? "customerEmail-error" : undefined}
                  {...register("customerEmail")}
                />
                {errors.customerEmail && (
                  <p id="customerEmail-error" className="ui-field-error">
                    {errors.customerEmail.message}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-ink-100 bg-cream-50 p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink-900 text-xs font-medium text-cream-50">2</span>
              <h2 className="font-display text-lg text-ink-900">Delivery address</h2>
            </div>
            {addressData && addressData.addresses.length > 0 && (
              <div className="mb-4">
                <Label htmlFor="savedAddress">Use a saved address</Label>
                <Select
                  id="savedAddress"
                  value={selectedAddressId}
                  onChange={(e) => {
                    setSelectedAddressId(e.target.value);
                    if (e.target.value) handleUseSavedAddress(e.target.value);
                  }}
                >
                  <option value="">Enter manually…</option>
                  {addressData.addresses.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label || a.fullName} — {a.area}, {a.district}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {/* Address first, the way people write it; the place box below reads the thana out of it. */}
              <div className="sm:col-span-2">
                <Label htmlFor="shippingAddressLine">Full address</Label>
                <Textarea
                  id="shippingAddressLine"
                  rows={2}
                  placeholder="House, road, area — e.g. House 12, Road 3, Mirpur 10, Dhaka"
                  autoComplete="street-address"
                  aria-invalid={!!errors.shippingAddressLine}
                  aria-describedby={errors.shippingAddressLine ? "shippingAddressLine-error" : undefined}
                  {...register("shippingAddressLine")}
                />
                {errors.shippingAddressLine && (
                  <p id="shippingAddressLine-error" className="mt-1 text-xs text-danger-600">
                    {errors.shippingAddressLine.message}
                  </p>
                )}
              </div>
              <DeliveryPlaceField
                id="shippingArea"
                lang="en"
                className="sm:col-span-2"
                addressLine={addressLine}
                district={shippingDistrict}
                area={shippingArea}
                onChange={(p) => {
                  setValue("shippingDistrict", p.district, { shouldValidate: true });
                  setValue("shippingArea", p.area, { shouldValidate: true });
                }}
              />
              {zoneAsked && quote?.zoneChoices && (
                <div className="sm:col-span-2">
                  <DeliveryZoneChoice
                    id="deliveryZone"
                    lang="en"
                    choices={quote.zoneChoices}
                    value={zoneKey}
                    onChange={(k) => {
                      setZoneKey(k);
                      setZoneError(null);
                    }}
                    error={zoneError}
                  />
                </div>
              )}
              {/* A note is rare: a quiet link that opens the box, not a second address-sized field. */}
              <details className="sm:col-span-2" open={Boolean(watch("notes"))}>
                <summary className="inline-flex min-h-6 cursor-pointer items-center text-sm text-fg-muted underline-offset-2 hover:text-fg hover:underline">
                  Add a note for the shop
                </summary>
                <Label htmlFor="notes" className="sr-only">Order notes</Label>
                <Textarea id="notes" rows={2} className="mt-2" {...register("notes")} />
              </details>
            </div>
          </div>

          <div className="rounded-lg border border-ink-100 bg-cream-50 p-5">
            <div className="mb-4 flex items-center gap-2.5">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink-900 text-xs font-medium text-cream-50">3</span>
              <h2 className="font-display text-lg text-ink-900">Payment method</h2>
            </div>
            <div className="space-y-2">
              {/* Store balance (docs/ORDER_ADJUSTMENTS.md §6, §18): a payment choice, so it sits with the payment methods and is
                  visible on every screen size. The server decides the amount; the summary only previews it. */}
              {storeBalance > 0 && (
                <label
                  className="flex items-start gap-3 rounded-lg border border-success-200 bg-success-50 p-3 text-sm text-ink-700"
                  data-testid="checkout-store-balance"
                >
                  <input type="checkbox" className="mt-0.5 accent-ink-900" checked={useStoreCredit} onChange={(e) => setUseStoreCredit(e.target.checked)} />
                  <Wallet size={16} className="mt-0.5 shrink-0 text-success-600" />
                  <span>
                    Use my store balance
                    <span className="block text-xs text-ink-500">Store Balance available: <Money value={storeBalance} /></span>
                    {useStoreCredit && quote && (
                      <span className="mt-1 block text-xs font-medium text-ink-900">
                        −<Money value={Math.min(storeBalance, quote.total)} /> from your balance · To pay <Money value={Math.max(0, quote.total - storeBalance)} />
                      </span>
                    )}
                  </span>
                </label>
              )}
              {codEnabled && (
                <label className="flex items-center gap-3 rounded-lg border border-ink-200 p-3 text-sm transition-colors duration-150 ease-smooth has-[:checked]:border-ink-900 has-[:checked]:bg-ink-50">
                  <input type="radio" value="COD" className="accent-ink-900" {...register("paymentMethod")} defaultChecked={paymentMethod === "COD"} />
                  <Banknote size={16} className="text-ink-400" />
                  Cash on Delivery
                </label>
              )}
              {onlinePaymentEnabled && (
                <label className="flex items-center gap-3 rounded-lg border border-ink-200 p-3 text-sm transition-colors duration-150 ease-smooth has-[:checked]:border-ink-900 has-[:checked]:bg-ink-50">
                  <input
                    type="radio"
                    value="SSLCOMMERZ"
                    className="accent-ink-900"
                    {...register("paymentMethod")}
                    defaultChecked={paymentMethod === "SSLCOMMERZ"}
                  />
                  <Smartphone size={16} className="text-ink-400" />
                  <span>
                    Digital Payment
                    <span className="block text-xs text-ink-400">bKash, Nagad &amp; Card via SSLCommerz</span>
                  </span>
                </label>
              )}
              {epsPaymentEnabled && (
                <label className="flex items-center gap-3 rounded-lg border border-ink-200 p-3 text-sm transition-colors duration-150 ease-smooth has-[:checked]:border-ink-900 has-[:checked]:bg-ink-50">
                  <input type="radio" value="EPS_PG" className="accent-ink-900" {...register("paymentMethod")} defaultChecked={paymentMethod === "EPS_PG"} />
                  <Smartphone size={16} className="text-ink-400" />
                  <span>
                    Digital Payment
                    <span className="block text-xs text-ink-400">bKash, Nagad &amp; Card via EPS</span>
                  </span>
                </label>
              )}
              {!anyPaymentMethodEnabled && (
                <p className="rounded-lg border border-danger-200 bg-danger-50 p-3 text-sm text-danger-600">
                  Checkout is temporarily unavailable — please try again later.
                </p>
              )}
              {errors.paymentMethod && <p className="text-xs text-danger-600">{errors.paymentMethod.message || "Please select a payment method"}</p>}
            </div>
            {(settingsData?.settings.paymentMethodsImageUrl ?? paymentMethods.length > 0) && (
              <div className="mt-4 border-t border-ink-100 pt-4">
                <p className="mb-2 text-[11px] ui-caps text-ink-400">Secure Payment Methods</p>
                {settingsData?.settings.paymentMethodsImageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={resolveImageUrl(settingsData.settings.paymentMethodsImageUrl)}
                    alt="Accepted payment methods"
                    className="h-auto w-full max-w-[220px] rounded-lg object-contain"
                  />
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    {paymentMethods.map((method) =>
                      method.logoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={method.id}
                          src={resolveImageUrl(method.logoUrl)}
                          alt={method.name}
                          title={method.name}
                          className="h-6 w-auto object-contain"
                        />
                      ) : (
                        <span key={method.id} className="text-[11px] ui-caps text-ink-400">
                          {method.name}
                        </span>
                      ),
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {submitError && <p className="text-sm text-danger-600">{submitError}</p>}

          {/* The tahafi preset on phones: the button rides at the bottom of the screen while the form scrolls, so the
              order is always one tap away; it settles in place at the end of the form. */}
          <div className={cn(stickyPlaceOrder && "sticky bottom-[calc(var(--dock-offset,0px)+0.75rem)] z-raised rounded-full shadow-floatLg lg:static lg:shadow-none")}>
            <Button type="submit" variant="brass" size="lg" className="w-full" disabled={!hydrated || isSubmitting || !anyPaymentMethodEnabled}>
              {isSubmitting
                ? "Placing order…"
                : useStoreCredit && storeBalance > 0 && quote
                  ? `Place Order — ${formatPrice(Math.max(0, quote.total - storeBalance))} to pay`
                  : `Place Order — ${money(shownTotal)}${zoneOpen ? " + delivery" : ""}`}
            </Button>
          </div>
          {paymentMethod === "COD" && (
            <p className="-mt-2 text-center text-xs text-fg-muted" data-testid="checkout-cod-note">
              Pay cash when it arrives · we&apos;ll call to confirm before shipping
            </p>
          )}
        </form>
      </div>
    </StorefrontPage>
  );
}
