import type { Metadata } from "next";
import Link from "next/link";
import { Banknote, Truck, MapPin, Wallet, PackageCheck, Ban } from "lucide-react";
import { EXCHANGE_SENTENCE, BD_DELIVERY_TIME_TEXT, dayRange, storePolicy, type StorePolicy, type StoreSettings } from "@clothing-brand/shared";
import { getSiteSettings } from "@/lib/api/storefront";
import { formatPrice } from "@/lib/format";
import { getSiteUrl, buildOpenGraph, storeShareImages } from "@/lib/seo";
import { StorefrontPage, StorefrontPageHeader } from "@/components/storefront/storefront-page";

// Now does a real server-side settings fetch for the og:image fallback below — without this,
// `next build` would try to statically prerender the page and fail (the api container isn't
// reachable during the Docker image build). Same reasoning as apps/web/app/(storefront)/page.tsx.
export const dynamic = "force-dynamic";

const TITLE = "Shipping & Returns";
const DESCRIPTION = "Delivery timelines, shipping fees, and our return & exchange policy.";

// A content page like this has no photo of its own — falls back to the store logo rather than
// shipping no og:image at all, so a share still renders a card instead of a blank/generic one.
export async function generateMetadata(): Promise<Metadata> {
  const { settings } = await getSiteSettings();
  return {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: `${getSiteUrl()}/shipping-returns` },
    ...buildOpenGraph({
      siteName: settings.storeName,
      title: TITLE,
      description: DESCRIPTION,
      url: `${getSiteUrl()}/shipping-returns`,
      images: storeShareImages(settings),
    }),
  };
}

/** The store's own facts (Admin → Settings → Store policy), never a policy the code assumes. */
function shippingFacts(policy: StorePolicy, settings: StoreSettings) {
  const fee = (amount: string) => (Number(amount) === 0 ? "free" : formatPrice(amount, settings.currency));
  return [
    policy.handlingDays && {
      icon: Truck,
      title: "Order processing",
      body: `Every order is packed and dispatched within ${dayRange(policy.handlingDays)} business days of being placed.`,
    },
    {
      icon: MapPin,
      title: "Delivery time",
      body: `${BD_DELIVERY_TIME_TEXT.replace(/\.$/, "")} via courier.`,
    },
    {
      icon: Banknote,
      title: "Delivery charge",
      // The store's two zone fees, as on the product page; the checkout works out the exact one from the address.
      body: `Inside Dhaka: ${fee(settings.shippingFeeDhaka)}. Outside Dhaka: ${fee(settings.shippingFeeOutsideDhaka)}. You see the full total before you order.`,
    },
    policy.cashOnDelivery && {
      icon: Wallet,
      title: "Cash on Delivery",
      body: "Available on every order, nationwide — pay when your parcel arrives at your door.",
    },
  ].filter((fact): fact is { icon: typeof Truck; title: string; body: string } => Boolean(fact));
}

function returnSteps(policy: StorePolicy) {
  return [
    {
      step: "1",
      title: "Get in touch",
      body: (
        <>
          Reach us via the{" "}
          <Link href="/contact" className="text-ink-900 underline underline-offset-2 hover:text-brass-500">
            contact page
          </Link>{" "}
          {policy.returns ? `within ${policy.returns.days} days of delivery ` : ""}with your order number.
        </>
      ),
    },
    {
      step: "2",
      title: "Pack it up",
      body: policy.returns?.conditions
        ? "Make sure it meets the conditions above, and pack it securely in its original packaging."
        : "Pack it securely in its original packaging.",
    },
    {
      step: "3",
      title: "We take it from there",
      // An exchange-only store promises no refund (store-policy.ts).
      body: policy.exchange
        ? "Once received and inspected, we'll send your exchange and confirm by phone or email."
        : "Once received and inspected, we'll process your exchange or refund and confirm by phone or email.",
    },
  ];
}

export default async function ShippingReturnsPage() {
  const { settings } = await getSiteSettings();
  const policy = storePolicy(settings);
  return (
    <StorefrontPage>
      <StorefrontPageHeader
        breadcrumb={[{ name: "Shipping & Returns" }]}
        title="Shipping & Returns"
        description="What to expect after you check out — from dispatch to doorstep, and how to send something back if it's not quite right."
      />

      <div className="max-w-4xl">
        <section className="mb-16">
          <h2 className="mb-6 text-xs ui-caps tracking-[calc(0.2em*var(--caps-spread))] text-ink-400">Shipping</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
            {shippingFacts(policy, settings).map((fact) => (
              <div key={fact.title} className="rounded-2xl border border-ink-100 bg-cream-50 p-6">
                <span aria-hidden="true" className="glossy mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-brass-100 text-brass-600">
                  <fact.icon size={18} />
                </span>
                <h3 className="mb-1.5 font-display text-base text-ink-900">{fact.title}</h3>
                <p className="text-sm leading-relaxed text-ink-500">{fact.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className="mb-6 text-xs ui-caps tracking-[calc(0.2em*var(--caps-spread))] text-ink-400">{policy.exchange ? "Exchanges" : "Returns & Exchanges"}</h2>

          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-ink-100 bg-cream-50 p-6">
            <PackageCheck size={20} className="mt-0.5 shrink-0 text-ink-400" />
            <p className="text-sm leading-relaxed text-ink-700">
              {policy.returns ? (
                <>
                  {policy.returns.conditions ?? "Items"} can be returned or exchanged within{" "}
                  <strong className="font-semibold text-ink-900">{policy.returns.days} days</strong> of delivery.
                </>
              ) : policy.exchange ? (
                `${EXCHANGE_SENTENCE} We don't refund delivered orders.`
              ) : (
                "Get in touch about a return or exchange and we'll help you with the next steps."
              )}
            </p>
          </div>

          <ol className="mb-6 space-y-5">
            {returnSteps(policy).map((s) => (
              <li key={s.step} className="flex gap-4">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink-900 text-sm font-medium text-cream-50">{s.step}</span>
                <div>
                  <h3 className="mb-1 text-sm font-medium text-ink-900">{s.title}</h3>
                  <p className="text-sm leading-relaxed text-ink-500">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>

          <div className="flex items-start gap-3 rounded-2xl border border-dashed border-ink-200 p-5">
            <Ban size={18} className="mt-0.5 shrink-0 text-ink-400" />
            <p className="text-sm leading-relaxed text-ink-500">
              Items marked <strong className="font-medium text-ink-700">final sale</strong> are not eligible for {policy.exchange ? "exchange" : "return or exchange"}.
            </p>
          </div>
        </section>
      </div>
    </StorefrontPage>
  );
}
