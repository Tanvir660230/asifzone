import type { MetadataRoute } from "next";

type Icons = NonNullable<MetadataRoute.Manifest["icons"]>;

/** A store icon in one of the sizes the API makes from the uploaded favicon (apps/api settings/app-icon.ts). The favicon's
 * file name goes along as the version: a new favicon is a new address, so a phone never keeps the old one. */
function appIcon(faviconUrl: string, name: string): string {
  const version = faviconUrl.split("/").pop()!.replace(/-favicon\.png$|\.[a-z]+$/i, "");
  return `/api/settings/app-icon/${name}?v=${encodeURIComponent(version)}`;
}

/** The iPhone home-screen icon: the favicon without see-through corners, which iOS paints black. */
export function touchIconUrl(faviconUrl: string | null | undefined): string {
  return faviconUrl ? appIcon(faviconUrl, "touch-180.png") : "/apple-icon.png";
}

/** The icons of a web app manifest. "maskable" is the one Android cuts to the phone's own shape; without it the icon sits
 * small on a white disc. */
export function manifestIcons(faviconUrl: string | null | undefined): Icons {
  if (!faviconUrl) return [{ src: "/icon.png", sizes: "512x512", type: "image/png", purpose: "any" }];
  return [
    { src: faviconUrl, sizes: "512x512", type: "image/png", purpose: "any" },
    { src: appIcon(faviconUrl, "any-192.png"), sizes: "192x192", type: "image/png", purpose: "any" },
    { src: appIcon(faviconUrl, "maskable-192.png"), sizes: "192x192", type: "image/png", purpose: "maskable" },
    { src: appIcon(faviconUrl, "maskable-512.png"), sizes: "512x512", type: "image/png", purpose: "maskable" },
  ];
}
