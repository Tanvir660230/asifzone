/** An order's lines in one short line: "Oxford Shirt · M / Black × 2 +1 more". Empty when nothing is known. */
export function itemsInShort(items: string[]): string {
  if (items.length === 0) return "";
  return items.length === 1 ? items[0]! : `${items[0]} +${items.length - 1} more`;
}
