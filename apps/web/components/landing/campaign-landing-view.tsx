import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import DOMPurify from "isomorphic-dompurify";
import { BadgeCheck, Banknote, ChevronRight, Package, Phone, RotateCcw, Ruler, ShieldCheck, Shirt, Sparkles, Star, Truck, type LucideIcon } from "lucide-react";
import {
  landingVariants,
  mergeLandingProducts,
  storePolicy,
  toVideoEmbed,
  youtubeVideo,
  type LandingBackground,
  type LandingIcon,
  type LandingSection,
  type Product,
  type PublicLandingPage,
  type StoreSettings,
} from "@clothing-brand/shared";
import { TrackProductView } from "@/components/storefront/track-product-view";
import { getActiveSocialLinksSafe, getProductBySlug, getSiteSettings } from "@/lib/api/storefront";
import { formatPrice } from "@/lib/format";
import { resolveImageUrl } from "@/lib/image-url";
import { bn, bnRange, EXCHANGE_SHORT, standardLandingFaqs } from "@/lib/landing-content";
import { productDisplayPrice } from "@/lib/pricing-display";
import { buildOpenGraph, productSeoFields, storeTitle } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { LandingColorShowcase, LandingCountdown } from "./campaign-client";
import { LandingFaqList, LandingFooter, LandingHeader, telHref, whatsappOrderHref } from "./landing-chrome";
import { LandingColorPicker } from "./landing-color-picker";
import { LandingSelectionGallery } from "./landing-gallery";
import { LandingMoreProducts } from "./landing-more-products";
import { LandingOrderForm } from "./landing-order-form";
import { LandingContactButtons, LandingProductIntro } from "./landing-product-intro";
import { LandingReviews } from "./landing-reviews";
import { LandingSelectionProvider } from "./landing-selection";
import { LandingStickyCta } from "./landing-sticky-cta";
import { LandingVideo, type LandingVideoSource } from "./landing-video";

/* A campaign landing page (docs/VARIANT_GROUPS_AND_LANDING_PAGES.md §2): the admin's sections in the admin's order, around
   the same gallery, order form, tracking and checkout as a product's automatic landing page. Every option maps to a
   theme token, so a page looks right in every brand. Prices and stock come live from the product. */

/** The product as this page sells it: only the variants it offers, and none of the photos that belong only to the
 * others (otherwise they would show as "shared" photos for every colour). */
export function sellOnPage(product: Product, variantIds: string[]): Product {
  const variants = landingVariants(product.variants, variantIds);
  if (variants.length === product.variants.length) return product;
  const own = (v: Product["variants"][number]) => [...(v.images ?? []).map((i) => i.imageId), ...(v.imageId ? [v.imageId] : [])];
  const kept = new Set(variants.flatMap(own));
  const dropped = new Set(product.variants.filter((v) => !variants.includes(v)).flatMap(own).filter((id) => !kept.has(id)));
  return { ...product, variants, images: product.images.filter((i) => !dropped.has(i.id)) };
}

/** The page's products as one (a collection page's extras behind the same picker), as this page sells them. An extra
 * that fails to load is left out rather than taking the whole page down; the main product is required. */
export async function loadCampaignProduct(page: PublicLandingPage): Promise<Product | null> {
  const load = (slug: string) => getProductBySlug(slug).then((r) => r.product).catch(() => null);
  const [main, ...extras] = await Promise.all([load(page.productSlug), ...(page.extraProductSlugs ?? []).map(load)]);
  if (!main) return null;
  return campaignProduct(main, extras.filter((p): p is Product => p !== null), page.content);
}

/** Merge (collection pages) then trim to the page's chosen variants — shared by the live page and the editor's preview. */
export function campaignProduct(main: Product, extras: Product[], content: PublicLandingPage["content"]): Product {
  return sellOnPage(mergeLandingProducts(main, extras, content.displayName), content.variantIds);
}

export function campaignMetadata(page: PublicLandingPage, product: Product, storeName: string): Metadata {
  const seo = productSeoFields(product);
  const title = page.content.seoTitle || seo.title;
  const description = page.content.seoDescription || seo.description;
  const images = page.content.ogImageUrl ? [resolveImageUrl(page.content.ogImageUrl)] : seo.og.images;
  return {
    title: storeTitle(title, storeName),
    description,
    // A campaign page is for ads: search engines index the product page instead.
    alternates: { canonical: seo.canonical },
    robots: { index: false, follow: true },
    ...buildOpenGraph({ title, description, url: seo.canonical, siteName: storeName, images }),
  };
}

const ICONS: Record<LandingIcon, LucideIcon> = {
  truck: Truck,
  banknote: Banknote,
  rotate: RotateCcw,
  shield: ShieldCheck,
  star: Star,
  phone: Phone,
  sparkles: Sparkles,
  ruler: Ruler,
  package: Package,
  badge: BadgeCheck,
};

const BACKGROUNDS: Record<LandingBackground, string> = { canvas: "bg-canvas", surface: "bg-surface", muted: "bg-surface-muted" };

export async function CampaignLandingView({ page, product, previewBanner }: { page: PublicLandingPage; product: Product; previewBanner?: ReactNode }) {
  const [{ settings }, { links }] = await Promise.all([getSiteSettings(), getActiveSocialLinksSafe()]);
  const { content } = page;
  const money = (value: string | number) => formatPrice(value, settings.currency);
  const shown = productDisplayPrice(product);
  const hasWas = shown.was !== null && Number(shown.was) > Number(shown.price);
  const tel = telHref(settings.contactPhone);
  const whatsapp = whatsappOrderHref(links, product.name, money(shown.price));
  const heading = content.design.headingFont === "sans" ? "font-sans" : "font-display";
  const sections = content.sections.filter((s) => s.enabled && visible(s));

  const firstVideo = sections.find((s) => s.type === "video");
  const ctx: SectionContext = {
    product,
    settings,
    money,
    tel,
    whatsapp,
    heading,
    hasHero: sections.some((s) => s.type === "hero"),
    colorsAbove: sections.some((s) => s.type === "product"),
    videoAnchor: firstVideo ? `s-${firstVideo.id}` : null,
  };
  const blocks: ReactNode[] = [];
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i]!;
    // Gallery & price followed straight by the order form: from 1024px the form sits beside the photos, as on the
    // product's own landing page, instead of below them.
    const next = sections[i + 1];
    // Features between the two ("why this jacket", then the form) keep the pairing: they read above the form, in its column.
    const afterFeatures = sections[i + 2];
    if (s.type === "product" && next?.type === "features" && afterFeatures?.type === "order") {
      blocks.push(<ProductSection key={s.id} section={s} ctx={ctx} features={next} order={afterFeatures} />);
      i += 2;
      continue;
    }
    if (s.type === "product" && next?.type === "order") {
      blocks.push(<ProductSection key={s.id} section={s} ctx={ctx} order={next} />);
      i++;
      continue;
    }
    blocks.push(<SectionBlock key={s.id} section={s} ctx={ctx} />);
  }

  return (
    <LandingSelectionProvider product={product} defaultColor={content.defaultColor} defaultSize={content.defaultSize}>
      <TrackProductView productId={product.id} productName={product.name} categoryId={product.categoryId} variantIds={product.variants.filter((v) => v.isActive !== false).map((v) => v.id)} price={Number(shown.price)} />
      {previewBanner}
      <LandingHeader settings={settings} tel={content.design.headerCall ? tel : null} whatsapp={content.design.headerWhatsapp !== false ? whatsapp : null} />
      <main id="main-content" className={cn("flex-1", content.design.stickyCta ? "pb-28 lg:pb-0" : "")} lang="bn" data-testid="campaign-landing">
        {blocks}
      </main>
      <LandingFooter storeName={settings.storeName} />
      {content.design.stickyCta && (
        <LandingStickyCta price={money(shown.price)} was={hasWas ? money(shown.was!) : null} imageUrl={product.images[0] ? resolveImageUrl(product.images[0].url) : null} />
      )}
    </LandingSelectionProvider>
  );
}

/** An offer whose countdown has ended hides itself; a video shows only with a link it can play. */
function visible(s: LandingSection) {
  if (s.type === "video") return videoSource(s.url) !== null;
  return !(s.type === "offer" && s.endsAt && new Date(s.endsAt).getTime() <= Date.now());
}

/** What the player gets for a link: YouTube with its id (for the tap-to-play thumbnail), other embeds as they are. */
function videoSource(url: string): LandingVideoSource | null {
  const embed = url ? toVideoEmbed(url) : null;
  if (!embed) return null;
  if (embed.kind === "file") return embed;
  const yt = youtubeVideo(url);
  return yt ? { kind: "youtube", id: yt.id, src: embed.src } : embed;
}

interface SectionContext {
  product: Product;
  settings: StoreSettings;
  money: (v: string | number) => string;
  tel: string | null;
  whatsapp: string | null;
  heading: string;
  /** A hero holds the page's h1, so the product name steps down to h2. */
  hasHero: boolean;
  /** The page has a gallery: the colour is chosen right under it, where the photo changes in view. */
  colorsAbove: boolean;
  /** The first video section's anchor: the product block links to it ("ভিডিওতে দেখুন"). */
  videoAnchor: string | null;
}

function Band({ section, children, className, id, label }: { section: LandingSection; children: ReactNode; className?: string; id?: string; label?: string }) {
  return (
    <section id={id ?? `s-${section.id}`} aria-label={label} className={cn("scroll-mt-16 py-7 sm:py-14", BACKGROUNDS[section.background], className)} data-section={section.type}>
      {children}
    </section>
  );
}

function Title({ children, ctx, className }: { children: ReactNode; ctx: SectionContext; className?: string }) {
  return <h2 className={cn(ctx.heading, "text-xl font-bold leading-tight text-fg sm:text-3xl", className)}>{children}</h2>;
}

function SectionBlock({ section: s, ctx }: { section: LandingSection; ctx: SectionContext }) {
  const { product, settings } = ctx;
  switch (s.type) {
    case "hero": {
      const src = s.imageUrl ? resolveImageUrl(s.imageUrl) : product.images[0] ? resolveImageUrl(product.images[0].url) : null;
      const center = s.align === "center";
      return (
        <Band section={s} className="py-0 sm:py-0">
          <div className={cn("mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:py-12 lg:items-center lg:gap-12", src && "lg:grid-cols-2", center && !src && "text-center")}>
            <div className={cn(center && "text-center lg:text-left")}>
              {s.eyebrow && <p className="text-sm font-semibold uppercase tracking-wide text-accent">{s.eyebrow}</p>}
              <h1 className={cn(ctx.heading, "mt-2 text-3xl font-bold leading-tight text-fg sm:text-4xl lg:text-5xl")}>{s.headline}</h1>
              {s.subheadline && <p className="mt-4 max-w-prose text-base leading-relaxed text-fg-muted sm:text-lg">{s.subheadline}</p>}
              <a
                href="#order"
                className="glossy mt-6 inline-flex h-12 items-center justify-center rounded-[var(--control-radius)] bg-accent px-8 text-base font-bold text-accent-fg shadow-float transition-[transform,background-color] duration-base ease-smooth hover:bg-accent-hover active:scale-[0.98]"
              >
                {s.ctaText || "এখনই অর্ডার করুন"}
              </a>
            </div>
            {src && (
              <div className="relative aspect-[4/5] overflow-hidden rounded-2xl bg-surface-muted sm:aspect-[5/4]">
                <Image src={src} alt={product.name} fill priority fetchPriority="high" sizes="(min-width: 1024px) 50vw, 100vw" className="object-cover" />
              </div>
            )}
          </div>
        </Band>
      );
    }
    case "product":
      return <ProductSection section={s} ctx={ctx} />;
    case "colors":
      return (
        <Band section={s}>
          <div className="mx-auto max-w-6xl px-4">
            <Title ctx={ctx}>{s.title}</Title>
            {s.subtitle && <p className="mt-2 text-base text-fg-muted">{s.subtitle}</p>}
            <div className="mt-6">
              <LandingColorShowcase />
            </div>
          </div>
        </Band>
      );
    case "features":
      return (
        <Band section={s}>
          <div className="mx-auto max-w-5xl px-4">
            <Title ctx={ctx}>{s.title}</Title>
            <FeatureList items={s.items} className="sm:grid-cols-2 sm:gap-x-8" />
          </div>
        </Band>
      );
    case "specs":
      return (
        <Band section={s}>
          <div className="mx-auto max-w-3xl px-4">
            <Title ctx={ctx}>{s.title}</Title>
            <dl className="mt-4 divide-y divide-line rounded-xl border border-line bg-surface">
              {s.rows.map((row, i) => (
                <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 px-4 py-3.5 text-sm sm:px-5">
                  <dt className="text-fg-muted">{row.label}</dt>
                  <dd className="font-medium text-fg">{row.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Band>
      );
    case "offer":
      return (
        <Band section={s}>
          <div className="mx-auto max-w-3xl px-4 text-center">
            {s.badge && <span className="inline-block rounded-[var(--chip-radius)] bg-sale-500 px-3 py-1 text-sm font-bold text-white">{s.badge}</span>}
            <Title ctx={ctx} className="mt-3">
              {s.title}
            </Title>
            {s.text && <p className="mx-auto mt-3 max-w-prose text-base leading-relaxed text-fg-muted">{s.text}</p>}
            {s.endsAt && <LandingCountdown endsAt={s.endsAt} />}
          </div>
        </Band>
      );
    case "description": {
      const html = DOMPurify.sanitize(product.description ?? "");
      if (!html.trim()) return null;
      return (
        <Band section={s}>
          <div className="mx-auto max-w-3xl px-4">
            <Title ctx={ctx}>{s.title}</Title>
            <div className="prose prose-sm mt-5 max-w-none text-fg" lang="en" dangerouslySetInnerHTML={{ __html: html }} />
          </div>
        </Band>
      );
    }
    case "reviews":
      if (product.reviewCount === 0) return null;
      return (
        <Band section={s} id="reviews">
          <div className="mx-auto max-w-3xl px-4">
            <LandingReviews productId={product.id} anchor={false} />
          </div>
        </Band>
      );
    case "delivery": {
      const policy = storePolicy(settings);
      const { insideDhaka, outsideDhaka } = policy.deliveryDays;
      const rows = [
        { label: "ঢাকার ভেতরে", value: `${ctx.money(settings.shippingFeeDhaka)} · ${bnRange(insideDhaka)} দিন` },
        { label: "ঢাকার বাইরে", value: `${ctx.money(settings.shippingFeeOutsideDhaka)} · ${bnRange(outsideDhaka)} দিন` },
        { label: "পেমেন্ট", value: "ক্যাশ অন ডেলিভারি" },
        ...(policy.returns
          ? [{ label: "রিটার্ন", value: `ডেলিভারির ${bn(policy.returns.days)} দিনের মধ্যে` }]
          : policy.exchange
            ? [{ label: "এক্সচেঞ্জ", value: EXCHANGE_SHORT }]
            : []),
      ];
      return (
        <Band section={s}>
          <div className="mx-auto max-w-3xl px-4">
            <Title ctx={ctx}>{s.title}</Title>
            <dl className="mt-4 divide-y divide-line rounded-xl border border-line bg-surface">
              {rows.map((row) => (
                <div key={row.label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 px-4 py-3.5 text-sm sm:px-5">
                  <dt className="text-fg-muted">{row.label}</dt>
                  <dd className="font-medium tabular-nums text-fg">{row.value}</dd>
                </div>
              ))}
            </dl>
            <SizeReassurance product={product} />
          </div>
        </Band>
      );
    }
    case "faq": {
      const faqs = [...s.items, ...(s.includeStandard ? standardLandingFaqs(settings, storePolicy(settings), ctx.money) : [])];
      if (!faqs.length) return null;
      return (
        <Band section={s}>
          <div className="mx-auto max-w-3xl px-4">
            <Title ctx={ctx} className="mb-4">
              {s.title}
            </Title>
            <LandingFaqList faqs={faqs} />
          </div>
        </Band>
      );
    }
    case "trust":
      return (
        <Band section={s} className="py-6 sm:py-8">
          <ul className="mx-auto flex max-w-5xl flex-wrap justify-center gap-x-8 gap-y-4 px-4">
            {s.items.map((item, i) => {
              const Icon = ICONS[item.icon ?? "badge"];
              return (
                <li key={i} className="flex items-center gap-2.5 text-sm">
                  <Icon size={20} className="shrink-0 text-fg" aria-hidden="true" />
                  <span>
                    <span className="block font-semibold text-fg">{item.title}</span>
                    {item.text && <span className="block text-xs text-fg-muted">{item.text}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </Band>
      );
    case "order":
      return (
        <Band section={s} id="order" label={s.title}>
          <div className="mx-auto max-w-xl px-4">
            <OrderBlock section={s} ctx={ctx} />
          </div>
        </Band>
      );
    case "moreProducts":
      return (
        <Band section={s}>
          <div className="mx-auto max-w-3xl px-4">
            <Suspense fallback={null}>
              <LandingMoreProducts product={product} currency={settings.currency} />
            </Suspense>
          </div>
        </Band>
      );
    case "video": {
      const source = videoSource(s.url);
      if (!source) return null;
      const portrait = s.orientation === "portrait" || (s.orientation === "auto" && Boolean(youtubeVideo(s.url)?.short));
      const title = s.title || product.name;
      return (
        <Band section={s} label={title}>
          <div className={cn("mx-auto px-4", portrait ? "max-w-md" : "max-w-3xl")}>
            {s.title && (
              <Title ctx={ctx} className="mb-5 text-center">
                {s.title}
              </Title>
            )}
            <LandingVideo source={source} portrait={portrait} title={title} />
            {s.caption && <p className="mx-auto mt-4 max-w-prose text-center text-sm leading-relaxed text-fg-muted">{s.caption}</p>}
            <a
              href="#order"
              className="glossy mx-auto mt-6 flex h-12 w-full max-w-sm items-center justify-center rounded-[var(--control-radius)] bg-accent text-base font-bold text-accent-fg shadow-float transition-[transform,background-color] duration-base ease-smooth hover:bg-accent-hover active:scale-[0.98]"
            >
              এখনই অর্ডার করুন
            </a>
          </div>
        </Band>
      );
    }
  }
}

type OrderSection = Extract<LandingSection, { type: "order" }>;
type FeaturesSection = Extract<LandingSection, { type: "features" }>;

/** What the product has, one row each. With photos: the detail itself beside its words, divided by hairlines; an item
 * without a photo keeps its icon in the same column, so the words still line up. */
function FeatureList({ items, className }: { items: FeaturesSection["items"]; className?: string }) {
  const photos = items.some((item) => item.imageUrl);
  return (
    <ul className={cn("mt-6 grid", photos ? "mt-1" : "gap-y-6", className)}>
      {items.map((item, i) => {
        const Icon = item.icon ? ICONS[item.icon] : null;
        return (
          <li key={i} className={cn("flex gap-4", photos && "items-center border-b border-line py-3.5 last:border-b-0")}>
            {item.imageUrl ? (
              <span className="relative h-[5.5rem] w-[6.5rem] shrink-0 overflow-hidden rounded-xl bg-surface-muted">
                <Image src={resolveImageUrl(item.imageUrl)} alt="" fill sizes="104px" className="object-cover" />
              </span>
            ) : Icon ? (
              <span className={cn("flex shrink-0 items-center justify-center", photos ? "w-[6.5rem]" : "")}>
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-muted text-fg">
                  <Icon size={20} aria-hidden="true" />
                </span>
              </span>
            ) : null}
            <span className="min-w-0">
              <span className="block text-base font-semibold text-fg">{item.title}</span>
              {item.text && <span className="mt-1 block text-sm leading-relaxed text-fg-muted">{item.text}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** The last worry before a Cash on Delivery order, answered next to delivery: the sizes on sale, and the way to the size
 * finder. Only where the size guide has fit rules, as the finder itself. */
function SizeReassurance({ product }: { product: Product }) {
  if (!product.resolved?.sizeGuide?.chart?.fit?.enabled) return null;
  return (
    <a href="#landing-options" className="mt-4 flex items-center gap-4 rounded-xl border border-line bg-[var(--help-tint)] p-4 transition-transform duration-base active:scale-[0.99]" data-testid="landing-size-reassurance">
      <Shirt size={26} className="shrink-0 text-[color:var(--help-ink)]" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold text-fg">সাইজ নিয়ে চিন্তা নেই</span>
        <span className="mt-0.5 block text-sm font-medium text-[color:var(--help-ink)]">উচ্চতা ও ওজন দিয়ে সাইজ খুঁজে নিন</span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-[color:var(--help-ink)]" aria-hidden="true" />
    </a>
  );
}

function OrderBlock({ section, ctx, colorsAbove = ctx.colorsAbove }: { section: OrderSection; ctx: SectionContext; /** false: the photos are far above by now, so the form offers the colours itself. */ colorsAbove?: boolean }) {
  return (
    <>
      <h2 id="order-title" className={cn(ctx.heading, "text-xl font-bold text-fg sm:text-2xl")}>
        {section.title}
      </h2>
      {section.subtitle && <p className="mb-6 mt-1 text-sm leading-relaxed text-fg-muted">{section.subtitle}</p>}
      <div className={section.subtitle ? "" : "mt-6"}>
        <LandingOrderForm
          codEnabled={ctx.settings.codEnabled}
          ctaText={section.ctaText}
          colorsAbove={colorsAbove}
          deliveryFees={{ insideDhaka: ctx.money(ctx.settings.shippingFeeDhaka), outsideDhaka: ctx.money(ctx.settings.shippingFeeOutsideDhaka) }}
        />
      </div>
      <LandingContactButtons tel={ctx.tel} whatsapp={ctx.whatsapp} />
    </>
  );
}

function ProductSection({ section: s, ctx, order, features }: { section: Extract<LandingSection, { type: "product" }>; ctx: SectionContext; order?: OrderSection; features?: FeaturesSection }) {
  const { product, settings } = ctx;
  return (
    <Band section={s} className="pt-0 sm:pt-0 lg:pt-8">
      <div className="mx-auto max-w-6xl lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-12 lg:px-4">
        <div className="lg:sticky lg:top-24 lg:self-start">
          <LandingSelectionGallery />
          <LandingColorPicker placement="photos" />
        </div>
        <div className="px-4 pt-4 lg:px-0 lg:pt-0">
          <LandingProductIntro
            product={product}
            settings={settings}
            heading={ctx.heading}
            nameTag={ctx.hasHero ? "h2" : "h1"}
            showRating={s.showRating}
            showShortDescription={s.showShortDescription}
            showPromises={s.showPromises}
            videoHref={ctx.videoAnchor ? `#${ctx.videoAnchor}` : null}
          />
          {features && (
            <section id={`s-${features.id}`} className="mt-8 scroll-mt-16" aria-label={features.title} data-section="features">
              <h2 className={cn(ctx.heading, "text-xl font-bold text-fg sm:text-2xl")}>{features.title}</h2>
              <FeatureList items={features.items} />
            </section>
          )}
          {order ? (
            <section id="order" className={cn("-mx-4 mt-6 scroll-mt-16 px-4 py-6 shadow-float sm:mx-0 sm:rounded-2xl sm:p-6", BACKGROUNDS[order.background === "canvas" ? "surface" : order.background])} aria-labelledby="order-title">
              <OrderBlock section={order} ctx={ctx} colorsAbove={!features} />
            </section>
          ) : (
            <a
              href="#order"
              className="glossy mt-6 flex h-14 w-full items-center justify-center rounded-[var(--control-radius)] bg-accent text-lg font-bold text-accent-fg shadow-float transition-[transform,background-color] duration-base ease-smooth hover:bg-accent-hover active:scale-[0.98]"
            >
              এখনই অর্ডার করুন
            </a>
          )}
        </div>
      </div>
    </Band>
  );
}
