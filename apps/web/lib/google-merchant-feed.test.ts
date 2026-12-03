import { describe, expect, it } from "vitest";
import type { Product, ProductVariant } from "@clothing-brand/shared";
import { buildGoogleMerchantFeed, feedItem, type FeedContext } from "./google-merchant-feed";

const ctx: FeedContext = {
  siteUrl: "https://shop.test",
  storeName: "Asif Zone",
  currency: "BDT",
  mediaUrl: (ref) => `https://shop.test${ref}`,
};

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: "p1",
    name: "Cotton Panjabi",
    slug: "cotton-panjabi",
    description: "<p>Soft &amp; breathable</p>",
    shortDescription: null,
    brand: null,
    basePrice: "1200",
    category: { name: "Panjabi" },
    images: [
      { id: "i1", url: "/uploads/front.jpg", sortOrder: 0 },
      { id: "i2", url: "/uploads/blue.jpg", sortOrder: 1 },
    ],
    variants: [
      { id: "v1", sku: "PJ-W-M", barcode: null, size: "M", sizeLabel: null, color: "White", price: null, stock: 4, isActive: true, imageId: null },
      { id: "v2", sku: "PJ-B-L", barcode: null, size: "L", sizeLabel: null, color: "Blue", price: null, stock: 0, isActive: true, imageId: "i2" },
      { id: "v3", sku: "PJ-X", barcode: null, size: "XL", sizeLabel: null, color: "Red", price: null, stock: 9, isActive: false, imageId: null },
    ],
    pricing: {
      currency: "BDT",
      variants: {
        v1: { list: 1200, selling: 990, compareAt: 1200, flash: null },
        v2: { list: 1200, selling: 1200, compareAt: null, flash: null },
      },
    },
    availability: { variants: { v1: { sellable: true }, v2: { sellable: false } } },
    ...overrides,
  } as unknown as Product;
}

describe("Google Merchant feed", () => {
  it("lists each active variant under its product, with the ids the Google Ads tag sends", () => {
    const xml = buildGoogleMerchantFeed([product()], ctx);
    expect(xml.match(/<item>/g)).toHaveLength(2);
    expect(xml).toContain("<g:id>v1</g:id>");
    expect(xml).toContain("<g:id>v2</g:id>");
    expect(xml).not.toContain("<g:id>v3</g:id>");
    expect(xml.match(/<g:item_group_id>p1<\/g:item_group_id>/g)).toHaveLength(2);
  });

  it("uses the server's prices: a discount becomes price + sale_price", () => {
    const [v1, v2] = product().variants as [ProductVariant, ProductVariant];
    expect(feedItem(product(), v1, ctx)).toMatchObject({ "g:price": "1200.00 BDT", "g:sale_price": "990.00 BDT", "g:availability": "in_stock" });
    const plain = feedItem(product(), v2, ctx)!;
    expect(plain["g:price"]).toBe("1200.00 BDT");
    expect(plain["g:sale_price"]).toBeUndefined();
    expect(plain["g:availability"]).toBe("out_of_stock");
  });

  it("names the variant in the title, shows its own photo first, and falls back to the store as brand", () => {
    const blue = feedItem(product(), product().variants[1]!, ctx)!;
    expect(blue["g:title"]).toBe("Cotton Panjabi - Blue / L");
    expect(blue["g:image_link"]).toBe("https://shop.test/uploads/blue.jpg");
    expect(blue["g:additional_image_link"]).toEqual(["https://shop.test/uploads/front.jpg"]);
    expect(blue["g:brand"]).toBe("Asif Zone");
    expect(blue["g:link"]).toBe("https://shop.test/product/cotton-panjabi");
    expect(blue["g:identifier_exists"]).toBe("no");
  });

  it("labels each row for splitting campaigns: offer, stock, new arrival, price band", () => {
    const now = new Date("2026-12-04T00:00:00Z");
    const fresh = product({ createdAt: "2026-11-20T00:00:00Z", availability: { variants: { v1: { sellable: true, state: "LOW_STOCK" }, v2: { sellable: false, state: "OUT_OF_STOCK" } } } } as never);
    const [v1, v2] = fresh.variants as [ProductVariant, ProductVariant];
    expect(feedItem(fresh, v1, { ...ctx, now })).toMatchObject({
      "g:custom_label_0": "on-sale",
      "g:custom_label_1": "low-stock",
      "g:custom_label_2": "new-arrival",
      "g:custom_label_3": "500-999",
    });
    const old = product({ createdAt: "2026-01-01T00:00:00Z" } as never);
    expect(feedItem(old, v2, { ...ctx, now })).toMatchObject({ "g:custom_label_0": "full-price", "g:custom_label_2": "regular", "g:custom_label_3": "1000-1999" });
  });

  it("leaves out a product with no image, which Google would reject", () => {
    expect(buildGoogleMerchantFeed([product({ images: [] })], ctx)).not.toContain("<item>");
  });

  it("escapes text so a product name can't break the XML", () => {
    const xml = buildGoogleMerchantFeed([product({ name: `Kids <"Eid"> & More` })], ctx);
    expect(xml).toContain("Kids &lt;&quot;Eid&quot;&gt; &amp; More");
    expect(xml).toContain("<g:description>Soft &amp; breathable</g:description>");
  });
});
