import { z } from "zod";
import { orderStatusEnum, type OrderStatus } from "./schemas/order";

/**
 * What a store's own people call each order status (docs/STATUS_NAMES.md): Settings › Status names. Only the word changes.
 * Stock, courier, ads and accounts go by the status itself, and customers keep reading the built-in words.
 */
export const ORDER_STATUS_NAMES: Record<OrderStatus, string> = {
  PENDING: "Pending confirmation",
  CONFIRMED: "Confirmed",
  PROCESSING: "Processing",
  PACKED: "Packed",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  PARTIALLY_DELIVERED: "Partially delivered",
  CANCELLED: "Cancelled",
  RETURNED: "Returned",
  REFUNDED: "Refunded",
};
/** As long as the longest built-in name ("Pending confirmation"): longer pushes the Orders table wider. */
export const STATUS_WORD_MAX = 20;
export type StatusWords = Partial<Record<OrderStatus, string>>;

const STATUSES = orderStatusEnum.options as readonly OrderStatus[];
const tidy = (word: string) => word.replace(/\s+/g, " ").trim();
const key = (word: string) => tidy(word).toLowerCase();

/** Each renamed status whose name another status already has → that other status. */
export function statusWordProblems(words: { [S in OrderStatus]?: string | undefined }): Partial<Record<OrderStatus, OrderStatus>> {
  const nameOf = (s: OrderStatus) => key(words[s] ?? "") || key(ORDER_STATUS_NAMES[s]);
  const clash = (s: OrderStatus) => STATUSES.find((other) => other !== s && nameOf(other) === nameOf(s));
  return Object.fromEntries(STATUSES.filter((s) => key(words[s] ?? "") && clash(s)).map((s) => [s, clash(s)!]));
}

const word = z.string().transform(tidy).pipe(z.string().min(1).max(STATUS_WORD_MAX));
/** What is stored: only the renamed statuses. */
export const orderStatusWordsSchema = z
  .object(Object.fromEntries(STATUSES.map((s) => [s, word.optional()])) as Record<OrderStatus, z.ZodOptional<typeof word>>)
  .strict()
  .superRefine((words, ctx) => {
    for (const [status, other] of Object.entries(statusWordProblems(words))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [status], message: `"${ORDER_STATUS_NAMES[other as OrderStatus]}" already has this name` });
    }
  });

/** The store's own names; none when nothing is stored or it can't be read. */
export function readStatusWords(raw: unknown): StatusWords {
  const parsed = orderStatusWordsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : {};
}

/** Only the names that differ from the built-in ones, to store; null when none does. */
export function changedStatusWords(words: StatusWords): StatusWords | null {
  const changed = STATUSES.flatMap((s) => {
    const own = tidy(words[s] ?? "");
    return own && own !== ORDER_STATUS_NAMES[s] ? [[s, own] as const] : [];
  });
  return changed.length ? Object.fromEntries(changed) : null;
}
