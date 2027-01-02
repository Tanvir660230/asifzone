import { z } from "zod";

/**
 * How each printed paper looks (docs/PAPERS.md): Settings › Papers. Only what the store changed is stored; the rest is the
 * built-in look below, which is how every paper printed before this setting existed. Never changes a figure on a paper.
 */
export const PAPER_KINDS = ["invoice", "voucher", "statement", "payslip", "receipt"] as const;
export type PaperKind = (typeof PAPER_KINDS)[number];

/** A full sheet, or the narrow roll of a receipt printer. */
export const PAPER_SIZES = ["A4", "80mm", "58mm"] as const;
export type PaperSize = (typeof PAPER_SIZES)[number];
export const PAPER_NOTE_MAX = 400;

export interface PaperDesign {
  /** The size the print page opens with; it can still be changed there. */
  size: PaperSize;
  /** On a full sheet only: a roll is too narrow. */
  logo: boolean;
  /** The store's phone and email. */
  contact: boolean;
  /** The store's own address. */
  address: boolean;
  /** Lines to sign on, on a full sheet. Not on an invoice. */
  signatures: boolean;
  /** The product codes (SKU) on an invoice. */
  codes: boolean;
  /** The store's own words at the foot. */
  note: string;
}
export type PaperDesigns = Record<PaperKind, PaperDesign>;

const BASE: PaperDesign = { size: "A4", logo: true, contact: true, address: false, signatures: true, codes: false, note: "" };
export const PAPER_DEFAULTS: PaperDesigns = {
  invoice: { ...BASE, logo: false, signatures: false, codes: true },
  voucher: BASE,
  statement: BASE,
  payslip: { ...BASE, logo: false, contact: false, signatures: false },
  receipt: BASE,
};

const designSchema = z
  .object({
    size: z.enum(PAPER_SIZES),
    logo: z.boolean(),
    contact: z.boolean(),
    address: z.boolean(),
    signatures: z.boolean(),
    codes: z.boolean(),
    note: z.string().trim().max(PAPER_NOTE_MAX, `At most ${PAPER_NOTE_MAX} letters`),
  })
  .partial();
export const paperDesignSchema = z.object({ invoice: designSchema, voucher: designSchema, statement: designSchema, payslip: designSchema, receipt: designSchema }).partial();
export type PaperDesignInput = z.infer<typeof paperDesignSchema>;

/** Every paper's look: what the store saved over the built-in one. Anything unreadable falls back to the built-in look. */
export function readPaperDesigns(raw: unknown): PaperDesigns {
  const parsed = paperDesignSchema.safeParse(raw ?? {});
  const saved: PaperDesignInput = parsed.success ? parsed.data : {};
  return Object.fromEntries(PAPER_KINDS.map((k) => [k, { ...PAPER_DEFAULTS[k], ...saved[k] }])) as PaperDesigns;
}

/** Only what differs from the built-in look, to store; null when nothing does. */
export function changedPaperDesigns(designs: PaperDesigns): PaperDesignInput | null {
  const out: PaperDesignInput = {};
  for (const kind of PAPER_KINDS) {
    const now = { ...designs[kind], note: designs[kind].note.trim() };
    const entries = Object.entries(now).filter(([key, value]) => value !== PAPER_DEFAULTS[kind][key as keyof PaperDesign]);
    if (entries.length) out[kind] = Object.fromEntries(entries);
  }
  return Object.keys(out).length ? out : null;
}
