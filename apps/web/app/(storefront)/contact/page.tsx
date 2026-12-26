import type { Metadata } from "next";
import Link from "next/link";
import { Clock, Mail, MapPin, Package, Phone, HelpCircle, Truck } from "lucide-react";
import { getSiteSettings, getActiveSocialLinksSafe } from "@/lib/api/storefront";
import { fullAddressLines } from "@/lib/store-identity";
import { getSiteUrl, buildOpenGraph, storeShareImages } from "@/lib/seo";
import { StorefrontPage, StorefrontPageHeader } from "@/components/storefront/storefront-page";
import { ContactForm } from "@/components/storefront/contact-form";
import { SocialIcon } from "@/components/social-icon";
import { EmailText } from "@/components/storefront/email-link";
import { cn } from "@/lib/utils";

// Flat route with a real server-side settings fetch — see apps/web/app/(storefront)/page.tsx for why.
export const dynamic = "force-dynamic";

const TITLE = "Contact Us";
const DESCRIPTION = "Get in touch with our support team for order help, questions, or feedback.";

// A content page like this has no photo of its own — falls back to the store logo rather than
// shipping no og:image at all, so a share still renders a card instead of a blank/generic one.
export async function generateMetadata(): Promise<Metadata> {
  const { settings } = await getSiteSettings();
  return {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: `${getSiteUrl()}/contact` },
    ...buildOpenGraph({
      siteName: settings.storeName,
      title: TITLE,
      description: DESCRIPTION,
      url: `${getSiteUrl()}/contact`,
      images: storeShareImages(settings),
    }),
  };
}

export default async function ContactPage() {
  const [{ settings }, { links }] = await Promise.all([getSiteSettings(), getActiveSocialLinksSafe()]);
  const whatsapp = links.find((l) => l.platform === "WHATSAPP" && l.isActive);

  // The quickest ways first: a call or a WhatsApp message, then email.
  const methods = [
    settings.contactPhone && {
      icon: Phone,
      label: "Phone",
      value: settings.contactPhone,
      href: `tel:${settings.contactPhone}`,
    },
    whatsapp && {
      icon: null,
      label: "WhatsApp",
      value: "Message us instantly",
      href: whatsapp.url,
      external: true,
    },
    settings.contactEmail && {
      icon: Mail,
      label: "Email",
      value: settings.contactEmail,
      href: `mailto:${settings.contactEmail}`,
    },
    fullAddressLines(settings).length > 0 && {
      icon: MapPin,
      label: "Address",
      value: fullAddressLines(settings).join(", "),
    },
    settings.supportHours && {
      icon: Clock,
      label: "Hours",
      value: settings.supportHours,
    },
  ].filter(Boolean) as {
    icon: typeof Mail | null;
    label: string;
    value: string;
    href?: string;
    external?: boolean;
  }[];

  return (
    <StorefrontPage>
      <StorefrontPageHeader
        breadcrumb={[{ name: "Contact Us" }]}
        title="Contact Us"
        description={`Order questions, product help, or just feedback — reach out below${settings.supportHours ? "" : " and we usually reply within one business day"}.`}
      />

      {/* On a phone the call and WhatsApp buttons come before the form: they used to sit two screens down. Beside it from 1024px. */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-5 lg:grid-rows-[auto_1fr] lg:gap-x-16 lg:gap-y-6">
          {methods.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:col-span-2 lg:col-start-4 lg:row-start-1 lg:grid-cols-1">
            {methods.map((method) => {
              // An address or opening hours isn't something to tap.
              const Row = method.href ? "a" : "div";
              return (
              <Row
                key={method.label}
                {...(method.href && { href: method.href })}
                {...(method.external && { target: "_blank", rel: "noreferrer" })}
                className={cn(
                  "flex items-center gap-4 rounded-2xl border border-ink-100 bg-cream-50 p-4 lg:p-5",
                  method.href && "transition-all duration-200 ease-smooth hover:border-ink-200 hover:shadow-float",
                )}
              >
                <span aria-hidden="true" className="glossy flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brass-100 text-brass-600">
                  {method.icon ? <method.icon size={18} /> : <SocialIcon platform="WHATSAPP" size={18} />}
                </span>
                <span className="min-w-0">
                  <span className="block text-xs ui-caps text-ink-400">{method.label}</span>
                  {method.href?.startsWith("mailto:") ? (
                    <EmailText email={method.value} className="block truncate text-sm font-medium text-ink-900" />
                  ) : (
                    <span className="block break-words text-sm font-medium text-ink-900">{method.value}</span>
                  )}
                </span>
              </Row>
              );
            })}
          </div>
          )}

          <div className="lg:col-span-3 lg:col-start-1 lg:row-span-2 lg:row-start-1">
            <ContactForm />
          </div>

          <div className="self-start rounded-2xl border border-dashed border-ink-200 p-5 lg:col-span-2 lg:col-start-4">
            <p className="mb-3 text-xs ui-caps text-ink-400">Quick links</p>
            <div className="space-y-2 text-sm">
              <Link href="/track-order" className="flex items-center gap-2 text-ink-700 hover:text-brass-600">
                <Package size={15} className="text-ink-400" aria-hidden="true" /> Track an existing order
              </Link>
              <Link href="/shipping-returns" className="flex items-center gap-2 text-ink-700 hover:text-brass-600">
                <Truck size={15} className="text-ink-400" aria-hidden="true" /> Shipping &amp; returns policy
              </Link>
              <Link href="/faq" className="flex items-center gap-2 text-ink-700 hover:text-brass-600">
                <HelpCircle size={15} className="text-ink-400" aria-hidden="true" /> Frequently asked questions
              </Link>
            </div>
          </div>
      </div>
    </StorefrontPage>
  );
}
