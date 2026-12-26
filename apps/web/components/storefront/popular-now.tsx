"use client";

import { useEffect, useState } from "react";
import type { Product } from "@clothing-brand/shared";
import { fetchTrendingProducts } from "@/lib/api/storefront";
import { ProductCarousel } from "./product-carousel";
import { RecentlyViewedCarousel } from "./recently-viewed-carousel";

/** Under an empty page (a wishlist with nothing in it): what the shopper looked at before, then what others are buying,
 * so the page leads somewhere. Shows nothing until it has products, and nothing at all if they can't be fetched. */
export function PopularNow() {
  const [products, setProducts] = useState<Product[]>([]);
  useEffect(() => {
    let live = true;
    fetchTrendingProducts({ limit: 8 })
      .then(({ items }) => live && setProducts(items))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return (
    <div className="-mx-4 mt-4 sm:-mx-6 lg:-mx-8">
      <RecentlyViewedCarousel />
      <ProductCarousel title="Popular right now" products={products} />
    </div>
  );
}
