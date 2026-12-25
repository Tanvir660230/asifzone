"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { Select } from "@/components/ui/select";

const BASE_OPTIONS = [
  { value: "best_selling", label: "Best selling" },
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price: Low to High" },
  { value: "price_desc", label: "Price: High to Low" },
];

const RELEVANCE_OPTION = { value: "relevance", label: "Relevance" };

/** `defaultSort`: what the page opens in without a choice — the store's own setting (Settings › Orders & delivery › Product order).
 * `hasQuery`: only the search page (with an actual `q`) has anything for "Relevance" to be
 * relevant to — a plain category browse doesn't get the option. */
export function SortSelect({ hasQuery = false, defaultSort = "newest", className = "w-48" }: { hasQuery?: boolean; defaultSort?: string; className?: string } = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const current = searchParams.get("sort") ?? (hasQuery ? "relevance" : defaultSort);
  const options = hasQuery ? [RELEVANCE_OPTION, ...BASE_OPTIONS] : BASE_OPTIONS;

  function handleChange(value: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("sort", value);
    params.delete("page");
    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <Select aria-label="Sort products" value={current} onChange={(e) => handleChange(e.target.value)} className={className}>
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </Select>
  );
}
