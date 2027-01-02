type Row = { id?: string; sku?: string | null };

const skuOf = (r: Row | undefined) => (r?.sku ?? "").trim().toUpperCase();

/** Which rows of the form the last save created, and the ids they got. `rows`: the form as it is now; `sent`: what was
 * saved (the form may have changed while it ran); `saved`: what the server answered. A row is found by its SKU, or by its
 * place when its SKU was changed meanwhile. */
export function savedVariantIds(rows: readonly Row[], sent: readonly Row[], saved: ReadonlyArray<{ id: string; sku: string }>): Array<{ index: number; id: string }> {
  const taken = new Set(rows.map((r) => r.id).filter(Boolean));
  const out: Array<{ index: number; id: string }> = [];
  const given = new Set<number>();
  sent.forEach((row, place) => {
    const sku = skuOf(row);
    if (row.id || !sku) return;
    const id = saved.find((v) => skuOf(v) === sku)?.id;
    if (!id || taken.has(id)) return;
    const free = (i: number) => i >= 0 && i < rows.length && !rows[i]!.id && !given.has(i);
    const bySku = rows.findIndex((r, i) => free(i) && skuOf(r) === sku);
    const index = bySku >= 0 ? bySku : free(place) && rows.length >= sent.length ? place : -1;
    if (index < 0) return;
    given.add(index);
    taken.add(id);
    out.push({ index, id });
  });
  return out;
}
