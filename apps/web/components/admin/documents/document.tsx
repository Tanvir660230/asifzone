"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/tabs";
import * as settingsApi from "@/lib/api/settings";
import { cn } from "@/lib/utils";

/** The paper a document is printed on: a full sheet, or the narrow roll of a receipt printer. */
export type Paper = "A4" | "80mm" | "58mm";
const PAPERS: ReadonlyArray<{ value: Paper; label: string }> = [{ value: "A4", label: "A4" }, { value: "80mm", label: "80 mm" }, { value: "58mm", label: "58 mm" }];
const PAGE_RULE: Record<Paper, string> = {
  A4: "@page { size: A4; margin: 14mm; }",
  "80mm": "@page { size: 80mm auto; margin: 3mm; }",
  "58mm": "@page { size: 58mm auto; margin: 2mm; }",
};

interface DocumentPageProps {
  /** What is printed, for the button ("voucher" → "Print voucher"). */
  noun: string;
  loading?: boolean;
  /** Why it couldn't be loaded; with `onRetry` it offers another try. */
  error?: string | null;
  onRetry?: () => void;
  /** Receives the chosen paper, so a document can drop columns on a narrow roll. */
  children: (paper: Paper) => ReactNode;
}

/**
 * The frame every printable paper opens in (human-use track F2 — one document layout): Back, the paper size and Print
 * above the sheet, none of which print. Order invoices and payslips came first with their own copies of this; new papers
 * (purchase voucher, payment receipt, statements) use this one so they read and print the same way.
 */
export function DocumentPage({ noun, loading, error, onRetry, children }: DocumentPageProps) {
  const router = useRouter();
  const [paper, setPaper] = useState<Paper>("A4");
  if (loading) {
    return (
      <div className="ui-document-frame animate-pulse space-y-4" aria-busy="true" aria-label="Loading">
        <div className="h-6 w-40 rounded bg-surface-hover" />
        <div className="h-64 w-full rounded bg-surface-hover" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="ui-document-frame">
        <Alert variant="danger" title={`The ${noun} couldn't be loaded`} action={onRetry && <Button size="sm" variant="outline" onClick={onRetry}>Retry</Button>}>{error}</Alert>
      </div>
    );
  }
  return (
    <div className="ui-document-frame">
      <style>{PAGE_RULE[paper]}</style>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <button type="button" onClick={() => router.back()} className="flex min-h-11 items-center gap-1 text-sm text-fg-muted hover:text-fg">
          <ArrowLeft size={16} aria-hidden="true" /> Back
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<Paper> aria-label="Paper size" value={paper} onChange={setPaper} options={PAPERS} />
          <Button onClick={() => window.print()} size="sm" data-testid="document-print">
            <Printer size={14} aria-hidden="true" /> Print {noun}
          </Button>
        </div>
      </div>
      <div className="ui-document-paper" data-paper={paper}>{children(paper)}</div>
    </div>
  );
}

interface DocumentSheetProps {
  paper: Paper;
  /** What the paper is: "Purchase voucher", "Payment receipt". */
  title: string;
  /** Its own number; a paper without one prints none rather than an invented one. */
  number?: string | null;
  date?: string | null;
  /** A line under the number when the paper isn't final ("Not in the books yet"). */
  note?: ReactNode;
  children: ReactNode;
  /** Signature lines at the foot ("Received by", "Approved by"). */
  signatures?: string[];
}

/** One sheet: the store's own name, logo and contact at the head, the paper's title, number and date beside it. */
export function DocumentSheet({ paper, title, number, date, note, children, signatures }: DocumentSheetProps) {
  const settings = useQuery({ queryKey: ["settings"], queryFn: settingsApi.getSettings, staleTime: 300_000 });
  const s = settings.data?.settings;
  const narrow = paper !== "A4";
  return (
    <article className={cn("border border-line bg-surface text-fg print:break-after-page print:border-0 print:p-0", narrow ? "p-3 text-xs" : "p-5 text-sm sm:p-8")} data-testid="document-sheet" data-paper={paper}>
      <header className={cn("border-b border-line-subtle", narrow ? "mb-3 pb-3 text-center" : "mb-6 flex flex-wrap items-start justify-between gap-4 pb-5")}>
        <div className="min-w-0">
          {/* eslint-disable-next-line @next/next/no-img-element -- a printed paper: the store's own logo, as uploaded */}
          {s?.logoUrl && !narrow && <img src={s.logoUrl} alt="" className="mb-2 h-10 w-auto object-contain" />}
          <p className={cn("font-display text-fg", narrow ? "text-base" : "text-2xl")}>{s?.storeName ?? ""}</p>
          {(s?.contactPhone || s?.contactEmail) && <p className="text-fg-muted">{[s.contactPhone, s.contactEmail].filter(Boolean).join(" · ")}</p>}
        </div>
        <div className={cn("text-fg-muted", narrow ? "mt-2" : "sm:text-right")}>
          <h1 className={cn("font-semibold text-fg", narrow ? "text-sm" : "text-base")}>{title}</h1>
          {number && <p className="tabular-nums" data-testid="document-number">{number}</p>}
          {date && <p>{date}</p>}
          {note && <p className="font-semibold text-warning-fg">{note}</p>}
        </div>
      </header>
      {children}
      {signatures && signatures.length > 0 && !narrow && (
        <footer className="mt-16 grid gap-8" style={{ gridTemplateColumns: `repeat(${signatures.length}, minmax(0, 1fr))` }}>
          {signatures.map((label) => <p key={label} className="border-t border-line pt-2 text-xs text-fg-muted">{label}</p>)}
        </footer>
      )}
    </article>
  );
}

/** A label and its value on one line, the value right-aligned in tabular figures (totals, payments). */
export function DocumentLine({ label, value, strong }: { label: ReactNode; value: ReactNode; strong?: boolean }) {
  return (
    <p className={cn("flex justify-between gap-3 py-0.5", strong && "border-t border-line pt-2 font-semibold")}>
      <span className="min-w-0 text-fg">{label}</span>
      <span className="shrink-0 tabular-nums text-fg">{value}</span>
    </p>
  );
}
