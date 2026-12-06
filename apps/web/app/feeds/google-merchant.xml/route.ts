import { buildGoogleMerchantFeed } from "@/lib/google-merchant-feed";
import { getSiteSettings, listAllStorefrontProductsFull } from "@/lib/api/storefront";
import { absoluteMediaUrl } from "@/lib/runtime-config";
import { getSiteUrl } from "@/lib/seo";

// Same reasoning as sitemap.ts: the site URL and catalog are this installation's, read per request, never at build time.
export const dynamic = "force-dynamic";

/** The Google Merchant Center feed (lib/google-merchant-feed.ts). Add it in Merchant Center › Products › Feeds as a
 * scheduled fetch of https://<store>/feeds/google-merchant.xml. A failed catalog read answers 503, so Merchant Center
 * retries later instead of taking an empty feed as "every product removed". */
export async function GET() {
  try {
    const [{ settings }, products] = await Promise.all([getSiteSettings(), listAllStorefrontProductsFull()]);
    const xml = buildGoogleMerchantFeed(products, {
      siteUrl: getSiteUrl(),
      storeName: settings.storeName,
      currency: settings.currency,
      mediaUrl: absoluteMediaUrl,
    });
    return new Response(xml, {
      headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=900" },
    });
  } catch (err) {
    console.error("[feeds] google-merchant failed:", err);
    return new Response("Feed temporarily unavailable", { status: 503, headers: { "Retry-After": "600" } });
  }
}
