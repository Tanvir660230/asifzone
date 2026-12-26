import type { Metadata } from "next";
import { getSiteSettings } from "@/lib/api/storefront";
import { getSiteUrl, buildOpenGraph, storeShareImages } from "@/lib/seo";
import { buildFaqJsonLd } from "@/lib/structured-data";
import { StorefrontPage, StorefrontPageHeader } from "@/components/storefront/storefront-page";
import { FaqAccordion, type FaqGroup } from "@/components/storefront/faq-accordion";
import { HelpAside } from "@/components/storefront/help-aside";
import { BD_DELIVERY_TIME_TEXT, dayRange, jsonLdString, paymentMethodsSentence, returnPolicySentence, storePolicy, type StorePolicy } from "@clothing-brand/shared";

// Now does a real server-side settings fetch for the og:image fallback below — without this,
// `next build` would try to statically prerender the page and fail (the api container isn't
// reachable during the Docker image build). Same reasoning as apps/web/app/(storefront)/page.tsx.
export const dynamic = "force-dynamic";

const TITLE = "FAQ";
const DESCRIPTION = "Answers to common questions about ordering, shipping, and returns.";

// A content page like this has no photo of its own — falls back to the store logo rather than
// shipping no og:image at all, so a share still renders a card instead of a blank/generic one.
export async function generateMetadata(): Promise<Metadata> {
  const { settings } = await getSiteSettings();
  return {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: `${getSiteUrl()}/faq` },
    ...buildOpenGraph({
      siteName: settings.storeName,
      title: TITLE,
      description: DESCRIPTION,
      url: `${getSiteUrl()}/faq`,
      images: storeShareImages(settings),
    }),
  };
}

/** Questions about the store's own policy are answered from its settings (store-policy.ts), never from assumptions. */
function faqGroups(policy: StorePolicy): FaqGroup[] {
  return [
    {
      category: "Orders & Products",
      items: [
        {
          question: "How do I place an order?",
          answer: "Add items to your cart, choose a size and color if applicable, then head to checkout and fill in your delivery details.",
        },
        {
          question: "Can I change or cancel my order after placing it?",
          answer: "Reach out via our contact page as soon as possible — we can usually adjust or cancel an order before it's dispatched.",
        },
        {
          question: "Do you restock sold-out items?",
          answer: "Popular items are restocked when possible. Check back on the product page, or contact us to ask about a specific item.",
        },
      ],
    },
    {
      category: "Shipping & Delivery",
      items: [
        {
          question: "How long does delivery take?",
          answer: BD_DELIVERY_TIME_TEXT,
        },
        ...(policy.cashOnDelivery
          ? [{ question: "Do you offer Cash on Delivery?", answer: "Yes — Cash on Delivery is available on every order, nationwide." }]
          : []),
        {
          question: "Do you deliver outside Dhaka?",
          answer: `Yes, we deliver nationwide via courier partners, typically within ${dayRange(policy.deliveryDays.outsideDhaka)} business days.`,
        },
      ],
    },
    {
      category: policy.exchange ? "Exchanges" : "Returns & Exchanges",
      items: [
        {
          question: policy.exchange ? "Can I exchange an item, or get a refund?" : "Can I return or exchange an item?",
          answer: `${returnPolicySentence(policy) ?? "Get in touch and we'll help with a return or exchange."}${policy.exchange ? " We don't refund delivered orders." : ""} See our Shipping & Returns page for the full policy.`,
        },
        {
          question: policy.exchange ? "How do I ask for an exchange?" : "How do I start a return?",
          answer: `Contact us with your order number${policy.returns ? ` within ${policy.returns.days} days of delivery` : ""}, and we'll walk you through the next steps.`,
        },
        {
          question: policy.exchange ? "Can every item be exchanged?" : "Are all items eligible for return?",
          answer: `Most items ${policy.exchange ? "can" : "are"}, except those marked final sale at checkout — those are excluded from ${policy.exchange ? "exchanges" : "returns and exchanges"}.`,
        },
      ],
    },
    {
      category: "Payment & Account",
      items: [
        {
          question: "What payment methods do you accept?",
          answer: paymentMethodsSentence(policy),
        },
        {
          question: "Do I need an account to order?",
          answer: "No — you can check out as a guest. Creating an account just makes it faster to track orders and reorder later.",
        },
        {
          question: "How do I track my order?",
          answer: "Use the Track Order page with your order number and phone number to see live status.",
        },
      ],
    },
  ];
}

export default async function FaqPage() {
  const { settings } = await getSiteSettings();
  const groups = faqGroups(storePolicy(settings));
  return (
    <StorefrontPage>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(buildFaqJsonLd(groups)) }} />
      <StorefrontPageHeader
        breadcrumb={[{ name: "FAQ" }]}
        title="Frequently Asked Questions"
        description="Quick answers about ordering, shipping, and returns — still stuck? We're one message away."
      />

      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-16">
        <div className="min-w-0 max-w-3xl">
          <FaqAccordion groups={groups} />
        </div>
        <HelpAside />
      </div>
    </StorefrontPage>
  );
}
