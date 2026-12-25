import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import DOMPurify from "isomorphic-dompurify";
import { ChevronDown } from "lucide-react";
import { storePolicy, type Product } from "@clothing-brand/shared";
import { TrackProductView } from "@/components/storefront/track-product-view";
import { LandingColorPicker } from "@/components/landing/landing-color-picker";
import { LandingSelectionGallery } from "@/components/landing/landing-gallery";
import { LandingOrderForm } from "@/components/landing/landing-order-form";
import { LandingContactButtons, LandingProductIntro } from "@/components/landing/landing-product-intro";
import { LandingReviews } from "@/components/landing/landing-reviews";
import { LandingSelectionProvider } from "@/components/landing/landing-selection";
import { LandingStickyCta } from "@/components/landing/landing-sticky-cta";
import { LandingMoreProducts } from "@/components/landing/landing-more-products";
import { LandingFaqList, LandingFooter, LandingHeader, telHref, whatsappOrderHref } from "@/components/landing/landing-chrome";
import { CampaignLandingView, campaignMetadata, loadCampaignProduct } from "@/components/landing/campaign-landing-view";
import { getActiveSocialLinksSafe, getProductBySlug, getProductFamilies, getPublicLandingPage, getSiteSettings } from "@/lib/api/storefront";
import { formatPrice } from "@/lib/format";
import { resolveImageUrl } from "@/lib/image-url";
import { standardLandingFaqs } from "@/lib/landing-content";
import { productDisplayPrice } from "@/lib/pricing-display";
import { productSeoFields, storeTitle, buildOpenGraph } from "@/lib/seo";

interface Props {
  params: Promise<{ slug: string }>;
}

// Live stock and price on every visit: an ad sends people here at any moment.
export const dynamic = "force-dynamic";

async function loadProduct(slug: string) {
  try {
    return (await getProductBySlug(slug)).product;
  } catch {
    return null;
  }
}

/** A published campaign page at this address wins; otherwise the address is a product's own automatic page. A failed
 * lookup of the campaign page falls through to the product, so an API hiccup never hides a product's page. */
async function loadCampaign(slug: string) {
  const page = await getPublicLandingPage(slug).catch(() => null);
  if (!page) return null;
  const product = await loadCampaignProduct(page);
  return product ? { page, product } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const [campaign, { settings }] = await Promise.all([loadCampaign(slug), getSiteSettings()]);
  if (campaign) return campaignMetadata(campaign.page, campaign.product, settings.storeName);
  const product = await loadProduct(slug);
  if (!product) return { title: "Product not found" };
  const { title, description, canonical, og } = productSeoFields(product);
  return {
    title: storeTitle(title, settings.storeName),
    description,
    // The same product as /product/[slug]: search engines index that page; this one is for ads.
    alternates: { canonical },
    robots: { index: false, follow: true },
    ...buildOpenGraph({ title: og.title, description: og.description, url: canonical, siteName: settings.storeName, images: og.images }),
  };
}

export default async function ProductLandingPage({ params }: Props) {
  const { slug } = await params;
  const campaign = await loadCampaign(slug);
  if (campaign) return <CampaignLandingView page={campaign.page} product={campaign.product} />;

  const product = await loadProduct(slug);
  if (!product) notFound();
  return <AutomaticLandingView product={product} />;
}

/** A product's automatic landing page: one fixed layout for every published product, at its own slug. */
async function AutomaticLandingView({ product }: { product: Product }) {
  const [{ settings }, { links }, families] = await Promise.all([getSiteSettings(), getActiveSocialLinksSafe(), getProductFamilies(product.id)]);

  // A server component formats money in the store's own currency explicitly (lib/store-config.ts).
  const money = (value: string | number) => formatPrice(value, settings.currency);
  const shown = productDisplayPrice(product);
  const hasWas = shown.was !== null && Number(shown.was) > Number(shown.price);
  const policy = storePolicy(settings);
  const description = DOMPurify.sanitize(product.description ?? "");
  const whatsapp = whatsappOrderHref(links, product.name, money(shown.price));
  const tel = telHref(settings.contactPhone);
  // Real answers from this store's own settings and policy: nothing here is promised that the store hasn't set.
  const faqs = standardLandingFaqs(settings, policy, money);

  return (
    <LandingSelectionProvider product={product}>
      <TrackProductView productId={product.id} productName={product.name} categoryId={product.categoryId} variantIds={product.variants.filter((v) => v.isActive !== false).map((v) => v.id)} price={Number(shown.price)} />

      <LandingHeader settings={settings} tel={tel} whatsapp={whatsapp} />

      <main id="main-content" className="flex-1 pb-28 lg:pb-20" lang="bn">
        <div className="mx-auto max-w-6xl lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-12 lg:px-4 lg:pt-8">
          <div className="lg:sticky lg:top-24 lg:self-start">
            <LandingSelectionGallery />
            <LandingColorPicker placement="photos" families={families} />
          </div>

          <div className="px-4 pt-5 lg:px-0 lg:pt-0">
            <LandingProductIntro product={product} settings={settings} />

            <section id="order" className="-mx-4 mt-6 scroll-mt-16 bg-surface px-4 py-6 shadow-float sm:mx-0 sm:rounded-2xl sm:p-6" aria-labelledby="order-title">
              <h2 id="order-title" className="text-xl font-bold text-fg">
                আপনার অর্ডারটি সম্পন্ন করুন
              </h2>
              <p className="mb-6 mt-1 text-sm leading-relaxed text-fg-muted">নিচের তথ্যগুলো দিন, আমরা ফোন করে আপনার অর্ডারটি কনফার্ম করব।</p>
              <LandingOrderForm
                codEnabled={settings.codEnabled}
                families={families}
                colorsAbove
                deliveryFees={{ insideDhaka: money(settings.shippingFeeDhaka), outsideDhaka: money(settings.shippingFeeOutsideDhaka) }}
              />
            </section>

            <LandingContactButtons tel={tel} whatsapp={whatsapp} />
          </div>
        </div>

        <div className="mx-auto mt-12 max-w-3xl space-y-12 px-4">
          {description.trim() && (
            <details className="group rounded-xl border border-line bg-surface" open>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-5 text-lg font-bold text-fg [&::-webkit-details-marker]:hidden">
                পণ্যের বিবরণ
                <ChevronDown size={20} className="shrink-0 transition-transform duration-base group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="prose prose-sm max-w-none px-5 pb-5 text-fg" lang="en" dangerouslySetInnerHTML={{ __html: description }} />
            </details>
          )}

          {/* Reviews before the questions: what other buyers say is what an unsure visitor scrolls down for. */}
          {product.reviewCount > 0 && <LandingReviews productId={product.id} />}

          <section aria-labelledby="faq-title">
            <h2 id="faq-title" className="mb-4 text-xl font-bold text-fg">
              যা জানতে চান
            </h2>
            <LandingFaqList faqs={faqs} />
          </section>

          <Suspense fallback={null}>
            <LandingMoreProducts product={product} currency={settings.currency} />
          </Suspense>
        </div>
      </main>

      <LandingFooter storeName={settings.storeName} />

      <LandingStickyCta price={money(shown.price)} was={hasWas ? money(shown.was!) : null} imageUrl={product.images[0] ? resolveImageUrl(product.images[0].url) : null} />
    </LandingSelectionProvider>
  );
}
