"use client";

import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/admin/page-header";
import { QueryErrorNotice } from "@/components/admin/query-error-notice";
import { ProductBuilder } from "@/components/admin/product-builder/builder";
import * as categoriesApi from "@/lib/api/categories";

export default function NewProductPage() {
  const { data } = useQuery({ queryKey: ["categories"], queryFn: () => categoriesApi.listCategories() });

  return (
    <div className="max-w-[1600px]">
      <PageHeader title="Add product" />
      <QueryErrorNotice className="mb-4" />
      <ProductBuilder categories={data?.categories ?? []} />
    </div>
  );
}
