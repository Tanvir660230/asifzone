/**
 * Financial Core admin API (/api/v1/finance — docs/FINANCE_PHASE_1.md §6, docs/FINANCE_PHASE_2.md §7). Money in major
 * units. Money movements and hand-entered statement lines carry an Idempotency-Key (lib/idempotency.ts).
 */
import { apiBlob, apiFetch } from "../api-client";

const BASE = "/api/v1/finance";
const qs = (params: Record<string, string | number | undefined | null>) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)])).toString();
  return s ? `?${s}` : "";
};

export type FinancialAccountKind = "CASH" | "BANK" | "MOBILE_WALLET" | "PAYMENT_GATEWAY" | "COURIER" | "OTHER" | "AD_PLATFORM";

export interface FinancialAccount {
  id: string;
  kind: FinancialAccountKind;
  name: string;
  provider: string | null;
  accountNumberLast4: string | null;
  accountTitle: string | null;
  branch: string | null;
  accountReference: string | null;
  metadata: Record<string, string | number | boolean | null> | null;
  approvalThreshold: number | null;
  currency: string;
  brandId: string | null;
  isActive: boolean;
  status: "ACTIVE" | "INACTIVE";
  ledgerAccount: { id: string; code: string; name: string };
  /** Owner's books §2: who holds this cash (cash accounts only). */
  custodian?: { id: string; name: string; email: string } | null;
  currentBalance: number;
  openingBalance: number;
  reconciliationStartDate: string | null;
  lastReconciledThrough: string | null;
  pendingMovements: number;
  createdAt: string;
  updatedAt: string;
}

export interface LedgerAccountSummary {
  id: string;
  code: string;
  name: string;
  type: string;
  isPostable: boolean;
  isActive: boolean;
}

export type MovementKind = "DEPOSIT" | "WITHDRAWAL" | "TRANSFER" | "ADJUSTMENT" | "OPENING_FUNDING" | "SUPPLIER_PAYMENT" | "SUPPLIER_REFUND";
export type MovementStatus = "PENDING_APPROVAL" | "POSTED" | "REJECTED" | "REVERSED";

export interface Movement {
  id: string;
  kind: MovementKind;
  status: MovementStatus;
  direction: "IN" | "OUT" | null;
  movementDate: string;
  amount: number;
  currency: string;
  fromAccount: { id: string; name: string; kind: FinancialAccountKind } | null;
  toAccount: { id: string; name: string; kind: FinancialAccountKind } | null;
  counterAccount: { id: string; code: string; name: string } | null;
  reference: string | null;
  description: string;
  reason: string | null;
  journalEntryId: string | null;
  reversalJournalEntryId: string | null;
  requestedByAdminId: string | null;
  approvedByAdminId: string | null;
  rejectionReason: string | null;
  reversalReason: string | null;
  /** Owner's books §2: a handover waits for this person to confirm the cash reached them. */
  receiverAdminId?: string | null;
  createdAt: string;
}

export type BankTransactionStatus = "UNMATCHED" | "PARTIALLY_MATCHED" | "MATCHED" | "ADJUSTMENT_REQUIRED" | "RECONCILED";

export interface BankMatch {
  id: string;
  status: "ACTIVE" | "REMOVED";
  amount: number;
  journalLineId: string;
  journalEntry: { id: string; number: number | null; entryDate: string; description: string; kind: string };
  matchedAt: string;
  adjustmentMovementId: string | null;
  removedAt: string | null;
  removalReason: string | null;
}

export interface BankTransaction {
  id: string;
  financialAccountId: string;
  transactionDate: string;
  valueDate: string | null;
  reference: string | null;
  description: string;
  debit: number;
  credit: number;
  amount: number;
  externalId: string | null;
  statementBalance: number | null;
  source: "MANUAL" | "CSV_IMPORT";
  status: BankTransactionStatus;
  matchedAmount: number;
  unmatchedAmount: number;
  adjustmentRequired: boolean;
  note: string | null;
  reconciliationId: string | null;
  matches: BankMatch[];
}

export interface LedgerLine {
  entryId: string;
  number: number | null;
  entryDate: string;
  kind: string;
  description: string;
  reference: string | null;
  debit: number;
  credit: number;
  balance: number;
}

export interface MatchCandidate {
  journalLineId: string;
  entryId: string;
  number: number | null;
  entryDate: string;
  kind: string;
  description: string;
  memo: string | null;
  debit: number;
  credit: number;
  remaining: number;
  exactAmount: boolean;
  dayDistance: number;
}

export interface Reconciliation {
  id: string;
  financialAccountId: string;
  status: "IN_PROGRESS" | "COMPLETED" | "ABANDONED";
  periodStart: string;
  periodEnd: string;
  openingStatementBalance: number;
  closingStatementBalance: number;
  ledgerOpeningBalance: number | null;
  ledgerBalance: number | null;
  statementMovement: number | null;
  difference: number | null;
  unexplainedDifference: number | null;
  statementGap: number | null;
  matchedCount: number;
  unmatchedCount: number;
  outstandingLedgerCount: number;
  adjustmentCount: number;
  notes: string | null;
  completedAt: string | null;
  abandonedAt: string | null;
  abandonReason: string | null;
  createdAt: string;
}

export interface ReconciliationDetail {
  reconciliation: Reconciliation;
  live: {
    ledgerOpeningBalance: number;
    ledgerBalance: number;
    statementMovement: number;
    difference: number;
    unexplainedDifference: number;
    statementGap: number;
    outstandingLedgerNet: number;
    unmatchedStatementNet: number;
    matchedCount: number;
    unmatchedCount: number;
    outstandingLedgerCount: number;
    adjustmentCount: number;
    earlierUnreconciledLines: number;
    canComplete: boolean;
  } | null;
  statementLines: BankTransaction[];
  outstandingLedgerLines: Array<Omit<MatchCandidate, "exactAmount" | "dayDistance">>;
}

export interface StatementMapping {
  date: string;
  valueDate?: string;
  description?: string;
  reference?: string;
  debit?: string;
  credit?: string;
  amount?: string;
  balance?: string;
  externalId?: string;
}

export interface StatementOptions {
  dateFormat: string;
  amountConvention: "POSITIVE_IS_MONEY_IN" | "POSITIVE_IS_MONEY_OUT";
  hasHeader: boolean;
  skipRows: number;
}

export interface StatementImportInput {
  financialAccountId: string;
  fileName?: string | null;
  csv: string;
  mapping: StatementMapping;
  options: StatementOptions;
}

export interface StatementPreview {
  header: string[] | null;
  rowCount: number;
  newRows: number;
  duplicateRows: number;
  errors: Array<{ line: number; message: string }>;
  rows: Array<{ line: number; transactionDate: string; description: string; reference: string | null; debit: number; credit: number; balance: number | null; duplicate: boolean }>;
}

export interface StatementImport {
  id: string;
  fileName: string | null;
  rowCount: number;
  importedCount: number;
  duplicateCount: number;
  errorCount: number;
  errors: Array<{ line: number; message: string }>;
  createdAt: string;
}

// ── accounts ────────────────────────────────────────────────────────────────────────────────────────────────────────
export const listFinancialAccounts = () => apiFetch<{ financialAccounts: FinancialAccount[] }>(`${BASE}/financial-accounts`);
export const getFinancialAccount = (id: string) => apiFetch<FinancialAccount>(`${BASE}/financial-accounts/${id}`);
export const getAccountLedger = (id: string, range: { from?: string; to?: string } = {}) =>
  apiFetch<{ openingBalance: number; closingBalance: number; lines: LedgerLine[]; truncated: boolean }>(`${BASE}/financial-accounts/${id}/ledger${qs(range)}`);
export const createFinancialAccount = (body: Record<string, unknown>) => apiFetch<FinancialAccount & { openingMovement: Movement | null }>(`${BASE}/financial-accounts`, { method: "POST", body });
export const updateFinancialAccount = (id: string, body: Record<string, unknown>) => apiFetch<FinancialAccount>(`${BASE}/financial-accounts/${id}`, { method: "PATCH", body });
export const listLedgerAccounts = () => apiFetch<{ accounts: LedgerAccountSummary[] }>(`${BASE}/accounts`);

// ── movements ───────────────────────────────────────────────────────────────────────────────────────────────────────
export const MOVEMENT_PATH: Record<Exclude<MovementKind, "OPENING_FUNDING" | "SUPPLIER_PAYMENT" | "SUPPLIER_REFUND">, string> = { DEPOSIT: "deposit", WITHDRAWAL: "withdrawal", TRANSFER: "transfer", ADJUSTMENT: "adjustment" };
export const requestMovement = (kind: Exclude<MovementKind, "OPENING_FUNDING" | "SUPPLIER_PAYMENT" | "SUPPLIER_REFUND">, body: Record<string, unknown>, idempotencyKey: string) =>
  apiFetch<{ movement: Movement; replayed: boolean }>(`${BASE}/movements/${MOVEMENT_PATH[kind]}`, { method: "POST", body, idempotencyKey });
export const listMovements = (q: { financialAccountId?: string; status?: MovementStatus; page?: number; pageSize?: number }) =>
  apiFetch<{ total: number; movements: Movement[] }>(`${BASE}/movements${qs(q)}`);
export const approveMovement = (id: string) => apiFetch<{ movement: Movement }>(`${BASE}/movements/${id}/approve`, { method: "POST", body: {} });
export const rejectMovement = (id: string, reason: string) => apiFetch<Movement>(`${BASE}/movements/${id}/reject`, { method: "POST", body: { reason } });
export const reverseMovement = (id: string, reason: string) => apiFetch<{ movement: Movement }>(`${BASE}/movements/${id}/reverse`, { method: "POST", body: { reason } });

// ── statement lines & matching ──────────────────────────────────────────────────────────────────────────────────────
export const listBankTransactions = (q: { financialAccountId?: string; status?: BankTransactionStatus; page?: number; pageSize?: number }) =>
  apiFetch<{ total: number; bankTransactions: BankTransaction[] }>(`${BASE}/bank-transactions${qs(q)}`);
export const createBankTransaction = (body: Record<string, unknown>, idempotencyKey: string) =>
  apiFetch<{ bankTransaction: BankTransaction; replayed: boolean }>(`${BASE}/bank-transactions`, { method: "POST", body, idempotencyKey });
export const matchCandidates = (id: string) => apiFetch<{ candidates: MatchCandidate[] }>(`${BASE}/bank-transactions/${id}/candidates`);
export const matchBankTransaction = (id: string, body: { journalLineId: string; amount?: number; reconciliationId?: string | null }) =>
  apiFetch<BankTransaction>(`${BASE}/bank-transactions/${id}/match`, { method: "POST", body });
export const unmatch = (matchId: string, reason: string) => apiFetch<BankTransaction>(`${BASE}/bank-matches/${matchId}/unmatch`, { method: "POST", body: { reason } });
export const flagBankTransaction = (id: string, adjustmentRequired: boolean, note?: string) =>
  apiFetch<BankTransaction>(`${BASE}/bank-transactions/${id}/flag`, { method: "POST", body: { adjustmentRequired, note } });
export const adjustBankTransaction = (id: string, body: { counterAccountId: string; reason: string; reconciliationId?: string | null }) =>
  apiFetch<{ movement: Movement; bankTransaction: BankTransaction }>(`${BASE}/bank-transactions/${id}/adjust`, { method: "POST", body });

// ── statement import ────────────────────────────────────────────────────────────────────────────────────────────────
export const previewStatementImport = (body: StatementImportInput) => apiFetch<StatementPreview>(`${BASE}/statement-imports/preview`, { method: "POST", body });
export const importStatement = (body: StatementImportInput) => apiFetch<{ import: StatementImport; replayed: boolean }>(`${BASE}/statement-imports`, { method: "POST", body });

// ── reconciliation ──────────────────────────────────────────────────────────────────────────────────────────────────
export const listReconciliations = (q: { financialAccountId?: string; page?: number; pageSize?: number } = {}) =>
  apiFetch<{ total: number; reconciliations: Reconciliation[] }>(`${BASE}/bank-reconciliations${qs(q)}`);
export const getReconciliation = (id: string) => apiFetch<ReconciliationDetail>(`${BASE}/bank-reconciliations/${id}`);
export const startReconciliation = (body: { financialAccountId: string; periodStart: string; periodEnd: string; openingStatementBalance: number; closingStatementBalance: number }) =>
  apiFetch<Reconciliation>(`${BASE}/bank-reconciliations`, { method: "POST", body });
export const autoMatch = (id: string) => apiFetch<{ matched: number }>(`${BASE}/bank-reconciliations/${id}/auto-match`, { method: "POST", body: {} });
export const completeReconciliation = (id: string, notes: string) => apiFetch<Reconciliation>(`${BASE}/bank-reconciliations/${id}/complete`, { method: "POST", body: { notes } });
export const abandonReconciliation = (id: string, reason: string) => apiFetch<Reconciliation>(`${BASE}/bank-reconciliations/${id}/abandon`, { method: "POST", body: { reason } });

export const financeKeys = {
  all: ["finance"] as const,
  accounts: () => ["finance", "accounts"] as const,
  account: (id: string) => ["finance", "accounts", id] as const,
  ledgerAccounts: () => ["finance", "ledger-accounts"] as const,
  reconciliations: () => ["finance", "reconciliations"] as const,
  reconciliation: (id: string) => ["finance", "reconciliations", id] as const,
};

export const ACCOUNT_KIND_LABEL: Record<FinancialAccountKind, string> = {
  CASH: "Cash",
  BANK: "Bank",
  MOBILE_WALLET: "Mobile wallet",
  PAYMENT_GATEWAY: "Payment gateway",
  COURIER: "Courier COD",
  AD_PLATFORM: "Ad account",
  OTHER: "Other",
};

// ── Phase 3: commerce accounting, exceptions, settlements, checks (docs/FINANCE_PHASE_3.md §7) ──────────────────────

export interface CommerceStatus {
  openingDate: string | null;
  cursor: string | null;
  lastRunAt: string | null;
  lastRunStats: Record<string, unknown> | null;
  readiness: { ready: boolean; missing: string[] };
  events: Record<string, number>;
  eventsByType: Array<{ type: string; status: string; count: number }>;
}
export interface FinanceException {
  id: string;
  kind: string;
  status: "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
  title: string;
  sourceType: string;
  sourceId: string;
  orderId: string | null;
  orderNumber: string | null;
  amount: number | null;
  details: Record<string, unknown>;
  resolution: string | null;
  resolutionNote: string | null;
  estimatedUnitCost: number | null;
  createdAt: string;
}
export interface Settlement {
  id: string;
  status: "DRAFT" | "POSTED" | "REVERSED";
  source: "MANUAL" | "CSV_IMPORT" | "API_IMPORT";
  reference: string;
  evidence: string | null;
  settlementDate: string;
  clearingAccount: { id: string; name: string; kind: string };
  destinationAccount: { id: string; name: string; kind: string };
  grossAmount: number;
  netAmount: number;
  feeAmount: number;
  adjustmentAmount: number;
  adjustmentReason: string | null;
  unmatchedLines: number;
  lines: Array<{ id: string; lineNo: number; orderId: string | null; orderNumber: string | null; externalRef: string | null; amount: number; fee: number; adjustment: number; matchStatus: "MATCHED" | "UNMATCHED"; outsideSale?: boolean }>;
  outsideSaleLines?: number;
}
export interface CheckResult {
  id: string;
  checkKey: string;
  status: "MATCHED" | "DIFFERENCE" | "NOT_APPLICABLE" | "ERROR";
  expected: number | null;
  actual: number | null;
  difference: number | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export const commerceStatus = () => apiFetch<CommerceStatus>(`${BASE}/commerce/status`);
export interface SyncStats { skipped?: string; missingMappings?: string[]; orders: number; customerCredits: number; stockExceptions: number; recorded: number; posted: number; failed: number }
export const syncCommerce = (full = false) => apiFetch<SyncStats>(`${BASE}/commerce/sync`, { method: "POST", body: { full } });
export const orderAccounting = (orderId: string) =>
  apiFetch<{ orderId: string; events: Array<{ id: string; eventType: string; eventKey: string; status: string; financialDate: string; lastError: string | null; journalEntry: { id: string; number: number | null; reversedBy: { number: number | null } | null } | null }>; exceptions: FinanceException[] }>(`${BASE}/commerce/orders/${orderId}`);

export const listExceptions = (q: { status?: string; kind?: string; page?: number; pageSize?: number } = {}) =>
  apiFetch<{ total: number; openByKind: Record<string, number>; exceptions: FinanceException[] }>(`${BASE}/exceptions${qs(q)}`);
export const acknowledgeException = (id: string, note: string) => apiFetch<FinanceException>(`${BASE}/exceptions/${id}/acknowledge`, { method: "POST", body: { note } });
export const acknowledgeExceptions = (ids: string[], note: string) => apiFetch<{ acknowledged: number; skipped: string[] }>(`${BASE}/exceptions/acknowledge-many`, { method: "POST", body: { ids, note } });
export const approveEstimate = (id: string, unitCost: number, note: string) => apiFetch<{ outcomes: Record<string, string> }>(`${BASE}/exceptions/${id}/approve-estimate`, { method: "POST", body: { unitCost, note } });
export interface BusinessSettings {
  costPolicy: CostPolicy;
  business: { id: string; name: string; baseCurrency: string; timezone: string; fiscalYearStartMonth: number; openingDate: string | null };
  brands: Array<{ id: string; key: string; name: string; isActive: boolean }>;
  /** DRAFT while the opening balances are being prepared, POSTED once the books have started; null before either. */
  openingBalancesStatus: "DRAFT" | "POSTED" | null;
  postedJournals: number;
  /** The opening date can't change once anything is posted. */
  openingDateLocked: boolean;
  inventoryCostingActivatedAt: string | null;
  /** Owner alert for a stock gain booked as income (5210) at or above this value, major units (a decimal string). */
  inventoryGainAlertThreshold: string;
  /** Blueprint P1.2: the "Unpaid by Steadfast" reminder is hidden until this date (inclusive); null = shown. */
  courierUnpaidSnoozedUntil?: string | null;
}
export const businessKeys = { settings: () => ["finance", "business"] as const };
export const getBusiness = () => apiFetch<BusinessSettings>(`${BASE}/business`);
export const updateBusiness = (body: { name?: string; fiscalYearStartMonth?: number; openingDate?: string; inventoryGainAlertThreshold?: number; courierUnpaidSnoozedUntil?: string | null; reason?: string | null }) =>
  apiFetch<BusinessSettings>(`${BASE}/business`, { method: "PATCH", body });

// ── opening balances (docs/FINANCE_PHASE_1.md §8): the books start from what the business holds and owes on the opening date
export type OpeningBalanceCategory = "CASH" | "BANK" | "MOBILE_WALLET" | "PAYMENT_ACCOUNT" | "INVENTORY" | "RECEIVABLE" | "PAYABLE" | "LOAN" | "FIXED_ASSET" | "CAPITAL" | "OTHER_ASSET" | "OTHER_LIABILITY" | "OTHER_EQUITY";
export type ValuationStatus = "KNOWN" | "ESTIMATED" | "MISSING";
export interface OpeningLine {
  id?: string; category: OpeningBalanceCategory; accountId: string | null; financialAccountId: string | null; side: "DEBIT" | "CREDIT"; amount: number;
  brandId: string | null; partyType: string | null; partyId: string | null; description: string | null;
}
export interface OpeningInventoryItem {
  variantId: string | null; sku: string; name: string; quantity: number; unitCost: number | null; valuationAmount: number | null;
  valuationStatus: ValuationStatus; valuationMethod: string; valuationSource: string | null; valuationDate: string;
  confidence: "HIGH" | "MEDIUM" | "LOW" | null; notes: string | null; brandId: string | null;
}
export interface OpeningBatch {
  id: string; status: "DRAFT" | "POSTED"; openingDate: string; notes: string | null; journalEntryId: string | null; postedAt: string | null;
  lines: OpeningLine[]; inventoryItems: OpeningInventoryItem[];
  summary: {
    lineDebits: number; lineCredits: number;
    inventory: { valuedTotal: number; known: { items: number; quantity: number; value: number }; estimated: { items: number; quantity: number; value: number }; missing: { items: number; quantity: number }; unvaluedQuantity: number };
    openingBalanceEquity: { side: "DEBIT" | "CREDIT"; amount: number };
  };
}
export const openingKeys = { all: ["finance", "opening-balances"] as const };
export const getOpeningBalances = () => apiFetch<{ openingDate: string | null; batch: OpeningBatch | null }>(`${BASE}/opening-balances`);
export const saveOpeningLines = (body: { notes?: string | null; lines: Array<Omit<OpeningLine, "id">> }) => apiFetch<OpeningBatch>(`${BASE}/opening-balances/lines`, { method: "PUT", body });
export const saveOpeningInventory = (items: OpeningInventoryItem[]) => apiFetch<OpeningBatch>(`${BASE}/opening-balances/inventory`, { method: "PUT", body: { items } });
export const prefillOpeningInventory = () => apiFetch<OpeningBatch>(`${BASE}/opening-balances/inventory/prefill`, { method: "POST", body: {} });
/** `nothingHeld`: the business held nothing on the opening date — the books start with no opening journal. */
export const postOpeningBalances = (body: { nothingHeld?: boolean } = {}) => apiFetch<{ batch: OpeningBatch; journal: { id: string; number: number | null } | null }>(`${BASE}/opening-balances/post`, { method: "POST", body });

// ── account mapping: which ledger account each kind of posting uses (docs/FINANCE_PHASE_1.md §3) ───────────────────────
export interface AccountMapping { key: string; account: { id: string; code: string; name: string } | null }
export const mappingKeys = { all: ["finance", "mappings"] as const };
export const listMappings = () => apiFetch<{ mappings: AccountMapping[] }>(`${BASE}/mappings`);
export const setMapping = (key: string, accountId: string, reason?: string) => apiFetch<AccountMapping>(`${BASE}/mappings/${encodeURIComponent(key)}`, { method: "PUT", body: { accountId, reason } });

// ── activity: accounting events from commerce, and the finance audit trail ─────────────────────────────────────────────
export type FinancialEventStatus = "RECEIVED" | "POSTED" | "FAILED" | "IGNORED";
export interface FinancialEventRow {
  id: string; eventType: string; sourceEntityType: string; sourceEntityId: string; financialDate: string; occurredAt: string; status: FinancialEventStatus;
  attempts: number; lastError: string | null; receivedAt: string; processedAt: string | null; journalEntry: { id: string; number: number | null } | null;
}
export interface FinanceAuditRow {
  id: string; actorType: string; actorLabel: string; action: string; entityType: string; entityId: string; reason: string | null; createdAt: string;
  before: unknown; after: unknown;
}
export const activityKeys = {
  events: (q: object) => ["finance", "events", q] as const,
  audit: (q: object) => ["finance", "audit", q] as const,
};
export const listFinancialEvents = (q: { status?: FinancialEventStatus; page?: number; pageSize?: number } = {}) =>
  apiFetch<{ total: number; page: number; pageSize: number; events: FinancialEventRow[] }>(`${BASE}/events${qs(q)}`);
export const retryFinancialEvent = (id: string) => apiFetch<{ outcome: unknown }>(`${BASE}/events/${id}/retry`, { method: "POST", body: {} });
export const listFinanceAudit = (q: { entityType?: string; q?: string; page?: number; pageSize?: number } = {}) =>
  apiFetch<{ total: number; page: number; pageSize: number; entries: FinanceAuditRow[] }>(`${BASE}/audit${qs(q)}`);
/** How a sale with no recorded cost is booked (blueprint P0.2): never, after a person approves an estimate, or at an
 * automatic labelled estimate (book average → recipe → last purchase → catalog). */
export type CostPolicy = "KNOWN_ONLY" | "APPROVED_ESTIMATES" | "AUTO_ESTIMATE";
export const setCostPolicy = (costPolicy: CostPolicy, reason: string) => apiFetch(`${BASE}/business/cost-policy`, { method: "PUT", body: { costPolicy, reason } });

export const listSettlements = (q: { status?: string; page?: number; pageSize?: number } = {}) => apiFetch<{ total: number; settlements: Settlement[] }>(`${BASE}/settlements${qs(q)}`);
export const createSettlement = (body: Record<string, unknown>, idempotencyKey: string) => apiFetch<{ settlement: Settlement; replayed: boolean }>(`${BASE}/settlements`, { method: "POST", body, idempotencyKey });
export const importSettlement = (body: Record<string, unknown>) => apiFetch<{ settlement: Settlement; replayed: boolean }>(`${BASE}/settlements/import`, { method: "POST", body });
export const postSettlement = (id: string) => apiFetch<{ settlement: Settlement }>(`${BASE}/settlements/${id}/post`, { method: "POST", body: {} });
export const reverseSettlement = (id: string, reason: string) => apiFetch<{ settlement: Settlement }>(`${BASE}/settlements/${id}/reverse`, { method: "POST", body: { reason } });
export const deleteSettlement = (id: string) => apiFetch<void>(`${BASE}/settlements/${id}`, { method: "DELETE" });
export const clearingPosition = (financialAccountId: string) =>
  apiFetch<{ account: { id: string; name: string; kind: string }; balance: number; openOrders: Array<{ orderId: string; orderNumber: string | null; orderStatus: string | null; received: number; settled: number; open: number }>; oversettled: unknown[]; unattributed: unknown[] }>(`${BASE}/clearing/${financialAccountId}`);

export const reconciliationChecks = () => apiFetch<{ checks: Array<{ key: string; label: string; description: string }> }>(`${BASE}/reconciliation/checks`);
export const runChecks = (checks?: string[]) => apiFetch<{ ok: boolean; results: CheckResult[] }>(`${BASE}/reconciliation/run`, { method: "POST", body: checks ? { checks } : {} });

export const CLEARING_KINDS = new Set<FinancialAccountKind>(["COURIER", "PAYMENT_GATEWAY", "OTHER"]);
export const listCheckRuns = (q: { checkKey?: string; page?: number; pageSize?: number } = {}) => apiFetch<{ total: number; runs: CheckResult[] }>(`${BASE}/reconciliation/runs${qs(q)}`);

// ── Phase 4C: the valuation cutover (docs/FINANCE_PHASE_4C.md) ────────────────────────────────────────────────────────
export type CutoverStatus = "DRAFT" | "APPROVED" | "POSTED";
export type CutoverValuationStatus = "KNOWN" | "ESTIMATED" | "MISSING";
export type CutoverCostSource = "OPENING_COUNT" | "CATALOG_VARIANT" | "CATALOG_PRODUCT" | "OWNER" | "SUPPLIER_INVOICE" | "NONE" | "ADDED_AT_POST";
export interface CutoverBatch {
  id: string;
  status: CutoverStatus;
  cutoverDate: string;
  notes: string | null;
  openingErrorAmount: number;
  openingErrorReason: string | null;
  approvedAt: string | null;
  postedAt: string | null;
  journalEntryId: string | null;
  summary: null | { variants: number; addedAtPost: number; known: number; estimated: number; missing: number; unvaluedUnits: number; ledgerBefore: number; valuation: number; inTransit: number; adjustment: number; toOpeningBalanceEquity: number; toCostAdjustments: number; activatedAt: string };
}
export interface CutoverSummary { lines: number; known: number; estimated: number; missing: number; missingUnits: number; draftValuation: number }
export interface CutoverOverview {
  batch: CutoverBatch | null;
  summary: CutoverSummary | null;
  preview: { ledger: number; valuation: number; inTransit: number; inTransitOrders: number; adjustment: number } | null;
  prerequisites: { openingDateSet: boolean; openingBalancesPosted: boolean; costingActive: boolean };
  costingActivatedAt: string | null;
}
export interface CutoverLine {
  id: string;
  variantId: string;
  sku: string;
  name: string;
  unitCost: number | null;
  valuationStatus: CutoverValuationStatus;
  costSource: CutoverCostSource;
  evidence: string | null;
  draftQuantity: number;
  postedQuantity: number | null;
  postedValue: number | null;
}
export interface CutoverLineInput { variantId: string; unitCost: number | null; valuationStatus: CutoverValuationStatus; costSource: Exclude<CutoverCostSource, "ADDED_AT_POST">; evidence?: string | null }

export const getCutover = () => apiFetch<CutoverOverview>(`${BASE}/inventory-cutover`);
export const listCutoverLines = (q: { status?: CutoverValuationStatus; search?: string; page?: number; pageSize?: number }) =>
  apiFetch<{ total: number; page: number; pageSize: number; lines: CutoverLine[] }>(`${BASE}/inventory-cutover/lines${qs(q)}`);
export const draftCutover = (notes?: string | null) => apiFetch<{ batch: CutoverBatch; summary: CutoverSummary }>(`${BASE}/inventory-cutover`, { method: "POST", body: notes === undefined ? {} : { notes } });
export const updateCutoverSettings = (body: { notes?: string | null; openingErrorAmount?: number; openingErrorReason?: string | null }) => apiFetch<CutoverBatch>(`${BASE}/inventory-cutover`, { method: "PATCH", body });
export const updateCutoverLines = (lines: CutoverLineInput[]) => apiFetch<{ updated: number; summary: CutoverSummary }>(`${BASE}/inventory-cutover/lines`, { method: "PATCH", body: { lines } });
export const approveCutover = (acknowledgeMissing: boolean) => apiFetch<{ batch: CutoverBatch; summary: CutoverSummary }>(`${BASE}/inventory-cutover/approve`, { method: "POST", body: { acknowledgeMissing } });
export const reopenCutover = (reason: string) => apiFetch<CutoverBatch>(`${BASE}/inventory-cutover/reopen`, { method: "POST", body: { reason } });
export const postCutover = () => apiFetch<{ batch: CutoverBatch; replayed: boolean }>(`${BASE}/inventory-cutover/post`, { method: "POST", body: {} });

// ── ERP E6: chart, journals, trial balance, statements (docs/FINANCE_STATEMENTS.md) ─────────────────────────────────────
export type LedgerAccountType = "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "COGS" | "EXPENSE" | "OTHER_INCOME" | "OTHER_EXPENSE";
export interface ChartAccount {
  id: string; code: string; name: string; description: string | null; type: LedgerAccountType; normalBalance: "DEBIT" | "CREDIT";
  parentId: string | null; isPostable: boolean; isSystem: boolean; isActive: boolean; isSensitive: boolean; mappings: string[];
  balance: number | null; restricted: boolean;
}
export interface JournalEntry {
  id: string; number: number | null; status: "DRAFT" | "POSTED"; kind: "MANUAL" | "OPENING_BALANCE" | "EVENT" | "REVERSAL" | "CORRECTION" | "TREASURY" | "ADJUSTMENT";
  entryDate: string; description: string; reference: string | null; brandId: string | null; totalDebit: number; totalCredit: number;
  sourceType: string | null; sourceId: string | null; reversesEntryId: string | null; correctsEntryId: string | null; reason: string | null; postedAt: string | null; createdAt: string;
  reversedBy?: unknown; correctedBy?: unknown;
  lines: Array<{ id: string; lineNo: number; accountId: string; debit: number; credit: number; memo: string | null; partyType: string | null; partyId: string | null }>;
}
export interface AccountLedger {
  account: { id: string; code: string; name: string; type: LedgerAccountType; normalBalance: "DEBIT" | "CREDIT" };
  openingBalance: number; closingBalance: number; truncated: boolean;
  lines: Array<{ entryId: string; number: number; entryDate: string; kind: string; description: string; reference: string | null; lineNo: number; debit: number; credit: number; memo: string | null; balance: number }>;
}
export interface TrialBalance {
  currency: string; range: { from: string | null; to: string | null };
  rows: Array<{ accountId: string; code: string; name: string; type: string; opening: number | null; periodDebit: number | null; periodCredit: number | null; closingDebit: number; closingCredit: number; balance: number | null }>;
  totalDebit: number; totalCredit: number; balanced: boolean;
}
export interface StatementSection { key: string; label: string; total: number; lines: Array<{ accountId: string | null; code: string; name: string; group: string; amount: number }> }
export interface ProfitAndLoss { sections: StatementSection[]; grossProfit: number; operatingProfit: number; netProfit: number; grossMarginPct: number | null }
export interface IncomeStatement { period: { from: string; to: string }; prior: { from: string; to: string }; current: ProfitAndLoss; priorPeriod: ProfitAndLoss }
export interface BalanceSheet { asOf: string; sections: StatementSection[]; totalAssets: number; totalLiabilitiesAndEquity: number; balanced: boolean }
export interface CashFlow { period: { from: string; to: string }; netProfit: number; sections: StatementSection[]; operatingCashFlow: number; netChange: number; money: { opening: number; change: number; closing: number; /** Where the closing money is. The three add up to `closing`. Absent from an older API. */ closingByPlace?: { inHand: number; withCouriersAndGateways: number; other: number } }; reconciles: boolean }

const range = (q: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(q).filter(([, v]) => v) as Array<[string, string]>).toString();
  return s ? `?${s}` : "";
};
export const ledgerKeys = {
  chart: () => ["finance", "chart"] as const,
  ledger: (id: string, q: object) => ["finance", "ledger", id, q] as const,
  journals: (q: object) => ["finance", "journals", q] as const,
  trialBalance: (q: object) => ["finance", "trial-balance", q] as const,
  statement: (kind: string, q: object) => ["finance", "statements", kind, q] as const,
};
export const listChart = () => apiFetch<{ accounts: ChartAccount[] }>(`${BASE}/accounts`);
export const getLedger = (id: string, q: { from?: string; to?: string } = {}) => apiFetch<AccountLedger>(`${BASE}/accounts/${id}/ledger${range(q)}`);
export const listJournals = (q: { status?: string; kind?: string; from?: string; to?: string; accountId?: string; page?: number; pageSize?: number } = {}) =>
  apiFetch<{ total: number; journals: JournalEntry[] }>(`${BASE}/journals${range(Object.fromEntries(Object.entries(q).map(([k, v]) => [k, v === undefined ? undefined : String(v)])))}`);
export const createJournal = (body: { entryDate: string; description: string; reference?: string | null; lines: Array<{ accountId: string; debit: number; credit: number; memo?: string | null }> }, idempotencyKey: string) =>
  apiFetch<{ journal: JournalEntry; replayed: boolean }>(`${BASE}/journals`, { method: "POST", body, idempotencyKey });
export const getJournal = (id: string) => apiFetch<JournalEntry>(`${BASE}/journals/${id}`);
export const postJournal = (id: string) => apiFetch<{ journal: JournalEntry }>(`${BASE}/journals/${id}/post`, { method: "POST", body: {} });
export const deleteJournal = (id: string) => apiFetch<void>(`${BASE}/journals/${id}`, { method: "DELETE" });
export const reverseJournal = (id: string, reason: string) => apiFetch<unknown>(`${BASE}/journals/${id}/reverse`, { method: "POST", body: { reason } });
/** Reverses a posted journal and posts its corrected version, in one step (kind CORRECTION). */
export const correctJournal = (id: string, body: { reason: string; entryDate?: string; description?: string; lines: Array<{ accountId: string; debit: number; credit: number; memo?: string | null }> }) =>
  apiFetch<{ reversal: JournalEntry; correction: JournalEntry; replayed: boolean }>(`${BASE}/journals/${id}/correct`, { method: "POST", body });
export const getTrialBalance = (q: { from?: string; to?: string } = {}) => apiFetch<TrialBalance>(`${BASE}/trial-balance${range(q)}`);
export const getIncomeStatement = (q: { from?: string; to?: string; brandId?: string } = {}) => apiFetch<IncomeStatement>(`${BASE}/statements/income${range(q)}`);
export const getBalanceSheet = (q: { asOf?: string; brandId?: string } = {}) => apiFetch<BalanceSheet>(`${BASE}/statements/balance-sheet${range(q)}`);
export const getCashFlow = (q: { from?: string; to?: string; brandId?: string } = {}) => apiFetch<CashFlow>(`${BASE}/statements/cash-flow${range(q)}`);

// ── ERP E7: expenses and recurring commitments (docs/FINANCE_EXPENSES.md) ────────────────────────────────────────────────
export type CostBehaviour = "FIXED" | "VARIABLE";
export type CommitmentFrequency = "MONTHLY" | "QUARTERLY" | "YEARLY";
export interface Expense {
  id: string; number: string; expenseDate: string; expenseAccount: { id: string; code: string; name: string }; amount: number; costBehaviour: CostBehaviour;
  payee: string | null; description: string; reference: string | null; evidence: string | null; commitment: { id: string; name: string } | null; periodKey: string | null;
  status: MovementStatus; paidFrom: { id: string; name: string } | null; movementId: string; note: string | null; createdAt: string;
}
export interface CommitmentPeriod { periodKey: string; dueDate: string; status: "PAID" | "AWAITING_APPROVAL" | "OVERDUE" | "DUE"; expense: { id: string; number: string; amount: number } | null }
export interface Commitment {
  id: string; name: string; expenseAccount: { id: string; code: string; name: string }; amount: number; monthlyAmount: number; frequency: CommitmentFrequency; dayOfMonth: number;
  startDate: string; endDate: string | null; costBehaviour: CostBehaviour; payee: string | null; financialAccount: { id: string; name: string } | null; isActive: boolean; notes: string | null;
  schedule: CommitmentPeriod[]; nextDue: CommitmentPeriod | null;
}
export interface CommitmentsOverview {
  asOf: string; commitments: Commitment[]; totals: { fixedMonthly: number; variableMonthly: number };
  overdue: Array<CommitmentPeriod & { commitmentId: string; name: string; amount: number }>; dueSoon: Array<CommitmentPeriod & { commitmentId: string; name: string; amount: number }>;
}
export interface ExpenseSummary {
  period: { from: string; to: string }; accounts: Array<{ account: { id: string; code: string; name: string }; fixed: number; variable: number; total: number }>;
  totals: { fixed: number; variable: number; total: number }; fixedMonthlyCommitments: number; grossMarginPct: number | null; breakEvenMonthlyRevenue: number | null;
}
export const expenseKeys = {
  all: ["finance", "expenses"] as const,
  list: (q: object) => ["finance", "expenses", "list", q] as const,
  summary: (q: object) => ["finance", "expenses", "summary", q] as const,
  commitments: () => ["finance", "expenses", "commitments"] as const,
};
export const listExpenses = (q: { from?: string; to?: string; pageSize?: number } = {}) => apiFetch<{ total: number; expenses: Expense[] }>(`${BASE}/expenses${range(Object.fromEntries(Object.entries(q).map(([k, v]) => [k, v === undefined ? undefined : String(v)])))}`);
export const getExpenseSummary = (q: { from?: string; to?: string } = {}) => apiFetch<ExpenseSummary>(`${BASE}/expenses/summary${range(q)}`);
export const recordExpense = (body: Record<string, unknown>, idempotencyKey: string) => apiFetch<{ expense: Expense; replayed: boolean }>(`${BASE}/expenses`, { method: "POST", body, idempotencyKey });
export const listCommitments = () => apiFetch<CommitmentsOverview>(`${BASE}/commitments`);
export const createCommitment = (body: Record<string, unknown>) => apiFetch<Commitment>(`${BASE}/commitments`, { method: "POST", body });
export const updateCommitment = (id: string, body: Record<string, unknown>) => apiFetch<Commitment>(`${BASE}/commitments/${id}`, { method: "PATCH", body });

// ── ERP E9: fixed assets and depreciation (docs/FINANCE_FIXED_ASSETS.md) ─────────────────────────────────────────────────
export type DepreciationMethod = "STRAIGHT_LINE" | "DECLINING_BALANCE";
export interface FixedAsset {
  id: string; number: string; name: string; category: string | null; assetAccount: { id: string; code: string; name: string }; acquisitionDate: string;
  cost: number; residualValue: number; usefulLifeMonths: number; method: DepreciationMethod; decliningRatePct: number | null; depreciationStart: string;
  openingAccumulatedDepreciation: number; accumulatedDepreciation: number; bookValue: number; lastDepreciatedMonth: string | null;
  nextCharge: { periodKey: string; amount: number } | null; monthsLeft: number; fullyDepreciatedBy: string | null;
  location: string | null; custodian: string | null; serialNumber: string | null; notes: string | null; sourceType: string; sourceRef: string | null;
  status: "IN_USE" | "DISPOSED"; disposedAt: string | null; disposalProceeds: number | null; disposalGainLoss: number | null; disposalReason: string | null;
}
export interface DepreciationRun { id: string; periodKey: string; status: "POSTED" | "REVERSED"; total: number; assets: number; createdAt: string; reversedAt: string | null; reversalReason: string | null }
export interface AssetRegister { asOf: string; assets: FixedAsset[]; totals: { cost: number; accumulatedDepreciation: number; bookValue: number; assets: number }; nextRun: string | null; nextRunCharge: number; runs: DepreciationRun[] }
export const assetKeys = { register: (q: object) => ["finance", "fixed-assets", q] as const };
export const getAssetRegister = (includeDisposed = false) => apiFetch<AssetRegister>(`${BASE}/fixed-assets${includeDisposed ? "?includeDisposed=true" : ""}`);
export const createAsset = (body: Record<string, unknown>) => apiFetch<FixedAsset>(`${BASE}/fixed-assets`, { method: "POST", body });
export const disposeAsset = (id: string, body: Record<string, unknown>) => apiFetch<FixedAsset>(`${BASE}/fixed-assets/${id}/dispose`, { method: "POST", body });
export const runDepreciation = (periodKey: string) => apiFetch<{ run: DepreciationRun; replayed: boolean }>(`${BASE}/depreciation-runs`, { method: "POST", body: { periodKey } });
export const reverseLatestDepreciation = (reason: string) => apiFetch<DepreciationRun>(`${BASE}/depreciation-runs/reverse-latest`, { method: "POST", body: { reason } });

// ── ERP E10: loans (docs/FINANCE_LOANS.md) ────────────────────────────────────────────────────────────────────────────
export type LoanRepaymentType = "ANNUITY" | "EQUAL_PRINCIPAL";
export interface Loan {
  id: string; number: string; lender: string; reference: string | null; principal: number; annualRatePct: number; termMonths: number; repaymentType: LoanRepaymentType;
  drawdownDate: string; firstDueDate: string; financialAccount: { id: string; name: string }; status: "AWAITING_APPROVAL" | "ACTIVE" | "REPAID" | "CANCELLED"; notes: string | null;
  drawn: number; principalRepaid: number; outstanding: number; interestAccrued: number; interestPaid: number; interestDue: number; lastAccruedMonth: string | null;
  nextInstalment: { dueDate: string; payment: number } | null;
  overdue: { amount: number; since: string | null; instalments: number };
  schedule: Array<{ n: number; dueDate: string; payment: number; interest: number; principal: number; balance: number }>;
  repayments: Array<{ id: string; paymentDate: string; interestPart: number; principalPart: number; reference: string | null; status: string }>;
}
export interface LoansOverview { asOf: string; loans: Loan[]; totals: { outstanding: number; interestDue: number; active: number }; nextAccrual: string | null; runs: Array<{ id: string; periodKey: string; status: "POSTED" | "REVERSED"; total: number; loans: number; reversalReason: string | null }> }
export const loanKeys = { all: () => ["finance", "loans"] as const };
export const listLoans = () => apiFetch<LoansOverview>(`${BASE}/loans`);
export const drawLoan = (body: Record<string, unknown>, idempotencyKey: string) => apiFetch<{ loan: Loan; replayed: boolean }>(`${BASE}/loans`, { method: "POST", body, idempotencyKey });
export const repayLoan = (id: string, body: Record<string, unknown>, idempotencyKey: string) => apiFetch<{ loan: Loan; replayed: boolean }>(`${BASE}/loans/${id}/repayments`, { method: "POST", body, idempotencyKey });
export const runLoanAccrual = (periodKey: string) => apiFetch<{ run: { periodKey: string; total: number } }>(`${BASE}/loan-accruals`, { method: "POST", body: { periodKey } });
export const reverseLoanAccrual = (reason: string) => apiFetch<{ periodKey: string }>(`${BASE}/loan-accruals/reverse-latest`, { method: "POST", body: { reason } });

// ── ERP E12: budgets, cash forecast & runway (docs/FINANCE_BUDGETS.md) ───────────────────────────────────────────────────
export interface BudgetSummary { id: string; name: string; startMonth: string; months: number; endMonth: string; notes: string | null; lines: number; updatedAt: string }
export interface BudgetRow {
  account: { id: string; code: string; name: string; type: LedgerAccountType };
  months: Array<{ periodKey: string; budget: number; actual: number }>;
  budgetYear: number; budgetYtd: number; actualYtd: number; variance: number; variancePct: number | null; favourable: boolean | null;
}
export interface BudgetVsActual { budget: { id: string; name: string; startMonth: string; months: number; notes: string | null }; months: string[]; through: string; rows: BudgetRow[]; totals: { netProfit: { budgetYear: number; budgetYtd: number; actualYtd: number; variance: number } } }
export interface CashForecast {
  asOf: string; weeks: number; opening: number; money: Array<{ name: string; kind: string; balance: number }>;
  lines: Array<{ date: string; week: number; source: "CLEARING" | "SUPPLIER_BILL" | "COMMITMENT" | "LOAN" | "PURCHASE_ORDER" | "PAYROLL"; label: string; amount: number; ref: string | null }>;
  byWeek: Array<{ week: number; from: string; to: string; inflow: number; outflow: number; closing: number }>;
  closing: number; lowest: { balance: number; week: number; date: string };
  runway: { averageMonthlyChange: number; months: number | null; basis: string };
}
export const budgetKeys = { list: () => ["finance", "budgets"] as const, one: (id: string) => ["finance", "budgets", id] as const, forecast: (weeks: number) => ["finance", "cash-forecast", weeks] as const };
export const listBudgets = () => apiFetch<{ budgets: BudgetSummary[] }>(`${BASE}/budgets`);
export const getBudget = (id: string) => apiFetch<BudgetVsActual>(`${BASE}/budgets/${id}`);
export const createBudget = (body: Record<string, unknown>) => apiFetch<{ id: string; name: string; lines: number }>(`${BASE}/budgets`, { method: "POST", body });
export const setBudgetLines = (id: string, lines: Array<{ accountId: string; periodKey: string; amount: number }>) => apiFetch<{ id: string }>(`${BASE}/budgets/${id}/lines`, { method: "PUT", body: { lines } });
export const getCashForecast = (weeks = 13) => apiFetch<CashForecast>(`${BASE}/cash-forecast?weeks=${weeks}`);

// ── alerts & month-end close (docs/FINANCE_ALERTS.md) ───────────────────────────────────────────────────────────────────
export type AlertSeverity = "critical" | "warning" | "info";
export interface FinanceAlert { key: string; severity: AlertSeverity; title: string; detail: string; count: number; amount: number | null; href: string; action: string }
export interface FinanceAlerts { asOf: string; alerts: FinanceAlert[]; counts: Record<AlertSeverity, number> }
export interface ChecklistStep { key: string; label: string; status: "DONE" | "TODO" | "NOT_APPLICABLE"; detail: string; href: string }
export interface MonthEndChecklist {
  month: string; from: string; to: string; asOf: string; ended: boolean;
  period: { id: string; status: "OPEN" | "SOFT_CLOSED" | "CLOSED"; closedAt: string | null } | null;
  steps: ChecklistStep[]; open: number; ready: boolean;
  /** Blueprint I-4: Final once CLOSED with every step done (or closed before the rule took effect); Draft otherwise. */
  label?: "FINAL" | "DRAFT";
  /** Step 11: in-scope campaigns and the days they still lack (spend > 0 or a confirmed zero). */
  adGaps?: Array<{ campaignId: string; name: string; missing: string[] }>;
  /** Match the money: each bank and wallet against the balance typed for it; what the courier still holds by the books. */
  money?: MoneyMatch[];
  courierHolds?: number | null;
}
export interface MoneyMatch {
  account: { id: string; name: string; kind: string };
  status: "TODO" | "MATCHED" | "DIFFERS";
  reconciled: boolean;
  check: { asOf: string; stated: number; books: number; difference: number; note: string | null; createdAt: string } | null;
}
export const recordBalanceCheck = (body: { financialAccountId: string; asOf: string; stated: number; note?: string | null }) =>
  apiFetch<{ id: string; asOf: string; stated: number; books: number; difference: number; matched: boolean }>(`${BASE}/balance-checks`, { method: "POST", body });
export const alertKeys = { all: ["finance", "alerts"] as const, monthEnd: (month: string) => ["finance", "month-end", month] as const };
export const getFinanceAlerts = () => apiFetch<FinanceAlerts>(`${BASE}/alerts`);
export const getMonthEnd = (month?: string) => apiFetch<MonthEndChecklist>(`${BASE}/month-end${month ? `?month=${month}` : ""}`);
/** `acknowledgeShares`: reopening a month already shared with partners (the shares stay; changes become corrections). */
export const changePeriod = (id: string, transition: "close" | "reopen", reason: string, acknowledgeShares = false) =>
  apiFetch<unknown>(`${BASE}/periods/${id}/${transition}`, { method: "POST", body: { reason, ...(acknowledgeShares ? { acknowledgeShares } : {}) } });

// ── payroll (docs/FINANCE_PAYROLL.md) ───────────────────────────────────────────────────────────────────────────────────
export type PayComponentKind = "EARNING" | "DEDUCTION" | "EMPLOYER_CONTRIBUTION";
export type PayCalculation = "FIXED" | "PERCENT_OF_BASIC";
type AccountRef = { id: string; code: string; name: string } | null;
export interface PayComponent { id: string; name: string; kind: PayComponentKind; calculation: PayCalculation; isBasic: boolean; ratePct: number | null; expenseAccount: AccountRef; liabilityAccount: (AccountRef & { type: string }) | null; isActive: boolean; sortOrder: number }
export interface PayTotals { gross: number; deductions: number; net: number; employerCost: number }
export interface Employee {
  id: string; number: string; name: string; designation: string | null; department: string | null; phone: string | null; payoutDetails: string | null;
  joinDate: string; leaveDate: string | null; notes: string | null; status: "ACTIVE" | "LEFT";
  nidNumber: string | null; address: string | null; emergencyContactName: string | null; emergencyContactPhone: string | null; photoFileId: string | null;
  payItems: Array<{ componentId: string; name: string; kind: PayComponentKind; calculation: PayCalculation; isBasic: boolean; amount: number | null; ratePct: number | null }>;
  standard: PayTotals;
}
export interface Payslip extends PayTotals {
  id: string; employee: { id: string; number: string; name: string; designation: string | null; payoutDetails: string | null }; daysPayable: number; daysInPeriod: number;
  lines: Array<{ componentId: string; name: string; kind: PayComponentKind; amount: number }>;
  payment: { status: "UNPAID" | "AWAITING_APPROVAL" | "PAID"; movement: { id: string; status: string; date: string; from: string | null } | null };
}
export interface PayRun extends PayTotals {
  id: string; number: string; periodKey: string; payDate: string; status: "DRAFT" | "POSTED" | "REVERSED"; notes: string | null; journalEntryId: string | null;
  postedAt: string | null; reversedAt: string | null; reversalReason: string | null; payslips: Payslip[]; unpaid: { count: number; amount: number };
}
export interface PayrollOverview {
  asOf: string; runs: PayRun[]; nextRunMonth: string | null; unpaidNet: number;
  withheld: Array<{ account: { id: string; code: string; name: string }; owed: number }>;
  remittances: Array<{ id: string; account: { code: string; name: string }; amount: number; periodKey: string | null; reference: string | null; status: string; date: string; from: string | null }>;
}
export const payrollKeys = { overview: () => ["finance", "payroll"] as const, components: () => ["finance", "payroll", "components"] as const, employees: () => ["finance", "payroll", "employees"] as const, run: (id: string) => ["finance", "payroll", "run", id] as const };
export const getPayroll = () => apiFetch<PayrollOverview>(`${BASE}/payroll`);
export const listPayComponents = () => apiFetch<{ components: PayComponent[] }>(`${BASE}/payroll/components`);
export const savePayComponent = (id: string | null, body: Record<string, unknown>) => apiFetch<PayComponent>(id ? `${BASE}/payroll/components/${id}` : `${BASE}/payroll/components`, { method: id ? "PATCH" : "POST", body });
export const listEmployees = () => apiFetch<{ asOf: string; employees: Employee[]; totals: { active: number; monthlyGross: number; monthlyNet: number; monthlyEmployerCost: number } }>(`${BASE}/payroll/employees`);
/** A private paper of an employee. Its bytes are read with `privateFileBlob` — it has no public address. */
export type EmployeeFileKind = "PHOTO" | "NID_FRONT" | "NID_BACK" | "CONTRACT" | "OTHER";
export interface PrivateFile { id: string; kind: EmployeeFileKind; label: string | null; originalName: string; mimeType: string; sizeBytes: number; createdAt: string }
export const employeeKey = (id: string) => ["finance", "payroll", "employees", id] as const;
/** A bonus or a one-time deduction for one month. WAITING: the month's pay isn't started; IN_DRAFT: on the draft payslip; POSTED: paid with that month. */
export interface PayAdjustment { id: string; employeeId: string; employee: string; type: "BONUS" | "DEDUCTION"; amount: number; periodKey: string; note: string | null; state: "WAITING" | "IN_DRAFT" | "POSTED" | "CANCELLED"; run: string | null; createdAt: string }
export const giveAdjustment = (body: { type: PayAdjustment["type"]; employeeId?: string; everyone?: boolean; amount: number; periodKey: string; note?: string }) =>
  apiFetch<{ adjustments: PayAdjustment[] }>(`${BASE}/payroll/adjustments`, { method: "POST", body });
export const cancelAdjustment = (id: string) => apiFetch<PayAdjustment>(`${BASE}/payroll/adjustments/${id}`, { method: "DELETE" });
/** Attendance: one mark per person per day (null = not marked). `locked` names the posted pay run that closes the month. */
export type AttendanceStatus = "PRESENT" | "ABSENT" | "LEAVE" | "UNPAID_LEAVE";
export interface PayrollRule { absentCutsPay: boolean; unpaidLeaveCutsPay: boolean }
export interface AttendanceDay {
  /** The holiday's name, or "Weekly day off", when the store is closed that day. */
  closed: string | null;
  date: string; today: string; locked: string | null; rule: PayrollRule;
  people: Array<{ employeeId: string; number: string; name: string; designation: string | null; photoFileId: string | null; status: AttendanceStatus | null }>;
  totals: { people: number; present: number; absent: number; leave: number; unpaidLeave: number; unmarked: number };
}
export interface AttendanceSummary { month: string; rule: PayrollRule; people: Array<{ employeeId: string; number: string; name: string; present: number; absent: number; leave: number; unpaidLeave: number; unmarked: number; daysCut: number }> }
export const attendanceKeys = { day: (date: string) => ["finance", "payroll", "attendance", "day", date] as const, month: (month: string) => ["finance", "payroll", "attendance", "month", month] as const };
export const getAttendanceDay = (date: string) => apiFetch<AttendanceDay>(`${BASE}/payroll/attendance?date=${date}`);
export const markAttendance = (date: string, marks: Array<{ employeeId: string; status: AttendanceStatus | null }>) => apiFetch<AttendanceDay>(`${BASE}/payroll/attendance`, { method: "PUT", body: { date, marks } });
export const getAttendanceSummary = (month: string) => apiFetch<AttendanceSummary>(`${BASE}/payroll/attendance/summary?month=${month}`);
export const updatePayrollRule = (body: Partial<PayrollRule>) => apiFetch<PayrollRule>(`${BASE}/payroll/attendance/rule`, { method: "PATCH", body });

/** Staff leave: one calendar year — the rule, the holidays, each person's balance (`left` null = no number set) and the requests. */
export type LeaveType = "LEAVE" | "UNPAID_LEAVE";
export type LeaveStatus = "PENDING" | "APPROVED" | "REFUSED" | "CANCELLED";
export type LeaveDecision = "APPROVE" | "REFUSE" | "CANCEL";
/** `weeklyOffDays`: 0 = Sunday … 6 = Saturday. */
export interface LeaveRule { paidLeaveDays: number | null; weeklyOffDays: number[] }
export interface LeaveRequest { id: string; employeeId: string; number: string; name: string; type: LeaveType; fromDate: string; toDate: string; days: number; reason: string | null; status: LeaveStatus }
export interface LeaveYear {
  year: number; today: string; rule: LeaveRule;
  holidays: Array<{ id: string; date: string; name: string }>;
  people: Array<{ employeeId: string; number: string; name: string; working: boolean; taken: number; booked: number; unpaid: number; left: number | null }>;
  requests: LeaveRequest[];
}
export const leaveKey = (year?: number) => ["finance", "payroll", "leave", year ?? "now"] as const;
export const getLeave = (year?: number) => apiFetch<LeaveYear>(`${BASE}/payroll/leave${year ? `?year=${year}` : ""}`);
export const askLeave = (body: { employeeId: string; type: LeaveType; fromDate: string; toDate: string; reason?: string; approve: boolean }) => apiFetch<{ id: string; days: number; status: LeaveStatus }>(`${BASE}/payroll/leave`, { method: "POST", body });
export const decideLeave = (id: string, decision: LeaveDecision) => apiFetch<{ id: string; status: LeaveStatus }>(`${BASE}/payroll/leave/${id}/decision`, { method: "POST", body: { decision } });
export const updateLeaveRule = (body: Partial<LeaveRule>) => apiFetch<LeaveRule>(`${BASE}/payroll/leave-rule`, { method: "PATCH", body });
export const addHoliday = (body: { date: string; name: string }) => apiFetch<{ id: string; date: string; name: string }>(`${BASE}/payroll/holidays`, { method: "POST", body });
export const removeHoliday = (id: string) => apiFetch<void>(`${BASE}/payroll/holidays/${id}`, { method: "DELETE" });
/** Money given ahead of pay and taken back from it. `repaid` is what posted pay runs took; `inDraft` sits on a draft payslip. */
export interface EmployeeAdvance { id: string; employeeId: string; amount: number; givenOn: string; instalment: number; firstPeriodKey: string; note: string | null; from: string | null; repaid: number; inDraft: number; balance: number; status: "OWED" | "REPAID" | "AWAITING_APPROVAL" | "VOID"; createdAt: string }
export const giveAdvance = (body: { employeeId: string; amount: number; fromFinancialAccountId: string; givenOn: string; instalment?: number | null; firstPeriodKey: string; note?: string }, idempotencyKey: string) =>
  apiFetch<EmployeeAdvance & { replayed: boolean }>(`${BASE}/payroll/advances`, { method: "POST", body, idempotencyKey });
export const getEmployee = (id: string) => apiFetch<{ employee: Employee; files: PrivateFile[]; adjustments: PayAdjustment[]; advances: EmployeeAdvance[] }>(`${BASE}/payroll/employees/${id}`);
export const addEmployeeFile = (id: string, kind: EmployeeFileKind, file: File, label?: string) => {
  const form = new FormData();
  form.append("kind", kind);
  if (label?.trim()) form.append("label", label.trim());
  form.append("file", file);
  return apiFetch<{ file: PrivateFile }>(`${BASE}/payroll/employees/${id}/files`, { method: "POST", body: form, isFormData: true });
};
export const privateFileKey = (id: string) => ["finance", "private-file", id] as const;
export const privateFileBlob = (id: string) => apiBlob(`${BASE}/files/${id}`);
export const removePrivateFile = (id: string) => apiFetch<{ id: string }>(`${BASE}/files/${id}`, { method: "DELETE" });
export const saveEmployee = (id: string | null, body: Record<string, unknown>) => apiFetch<Employee>(id ? `${BASE}/payroll/employees/${id}` : `${BASE}/payroll/employees`, { method: id ? "PATCH" : "POST", body });
export const createPayRun = (body: { periodKey: string; payDate?: string | null; notes?: string | null }) => apiFetch<PayRun>(`${BASE}/payroll/runs`, { method: "POST", body });
export const getPayRun = (id: string) => apiFetch<PayRun>(`${BASE}/payroll/runs/${id}`);
export const deletePayRun = (id: string) => apiFetch<void>(`${BASE}/payroll/runs/${id}`, { method: "DELETE" });
export const updatePayslip = (runId: string, payslipId: string, body: { daysPayable?: number; lines?: Array<{ componentId: string; amount: number }> }) => apiFetch<PayRun>(`${BASE}/payroll/runs/${runId}/payslips/${payslipId}`, { method: "PATCH", body });
export const setPayslipPresence = (runId: string, employeeId: string, present: boolean) => apiFetch<PayRun>(`${BASE}/payroll/runs/${runId}/employees/${employeeId}`, { method: present ? "POST" : "DELETE" });
export const postPayRun = (id: string) => apiFetch<PayRun>(`${BASE}/payroll/runs/${id}/post`, { method: "POST" });
export const reversePayRun = (id: string, reason: string) => apiFetch<PayRun>(`${BASE}/payroll/runs/${id}/reverse`, { method: "POST", body: { reason } });
export const payPayslips = (id: string, body: { payslipIds?: string[]; fromFinancialAccountId: string; paymentDate?: string; reference?: string | null }, idempotencyKey: string) =>
  apiFetch<{ run: PayRun; movementId: string; replayed: boolean }>(`${BASE}/payroll/runs/${id}/pay`, { method: "POST", body, idempotencyKey });
export const remitPayroll = (body: { liabilityAccountId: string; amount: number; fromFinancialAccountId: string; paymentDate?: string; periodKey?: string | null; reference?: string | null }, idempotencyKey: string) =>
  apiFetch<{ remittanceId: string; replayed: boolean }>(`${BASE}/payroll/remittances`, { method: "POST", body, idempotencyKey });

// ── partners & equity, foundation (docs/FINANCE_EQUITY.md) ──────────────────────────────────────────────────────────────
export interface Partner {
  id: string; number: string; name: string; phone: string | null; email: string | null; joinedOn: string; leftOn: string | null;
  agreedSharePct: number | null; agreementReference: string | null; notes: string | null;
  /** Share of ownership — not the share of profit (`profitSharePct`). */
  ownershipPct: number | null;
  role: PartnerRole; profitSharePct: number | null; shareFrom: string | null; lossRule: "ZERO_IN_LOSS_MONTHS" | "CARRY_LOSSES";
  shareConfirmed: boolean; shareConfirmedAt: string | null; shareConfirmedNote: string | null;
  capitalAccount: { id: string; code: string; name: string }; currentAccount: { id: string; code: string; name: string };
  balances: { capital: number; current: number; total: number };
}
export interface EquityOverview {
  asOf: string; partners: Partner[]; totals: { capital: number; current: number; total: number; agreedSharesPct: number };
  equity: { lines: Array<{ accountId: string | null; code: string; name: string; group: string | null; amount: number | null }>; total: number };
}
export const equityKeys = { overview: (asOf?: string) => ["finance", "equity", asOf ?? "today"] as const, ownerAdvances: () => ["finance", "equity", "owner-advances"] as const };

/** Owner decision Q-F: what is owed back to the owner, one line per purchase or expense he paid to be repaid. */
export interface OwnerAdvanceLine {
  id: string; date: string; description: string; sourceType: "StockPurchase" | "Expense"; sourceId: string;
  amount: number; repaid: number; outstanding: number;
  repayments: Array<{ movementId: string; status: string; date: string; amount: number }>;
}
export interface OwnerAdvances { lines: OwnerAdvanceLine[]; outstanding: number; ledgerBalance: number; unlinked: number }
export const getOwnerAdvances = () => apiFetch<OwnerAdvances>(`${BASE}/equity/owner/advances`);
export const repayOwner = (body: { fromFinancialAccountId: string; date?: string; lines: Array<{ advanceId: string; amount: number }>; note?: string | null }, idempotencyKey: string) =>
  apiFetch<{ movement: Movement; replayed: boolean }>(`${BASE}/equity/owner/repay`, { method: "POST", body, idempotencyKey });
export const getEquity = (asOf?: string) => apiFetch<EquityOverview>(`${BASE}/equity${asOf ? `?asOf=${asOf}` : ""}`);
export const savePartner = (id: string | null, body: Record<string, unknown>) => apiFetch<Partner>(id ? `${BASE}/equity/partners/${id}` : `${BASE}/equity/partners`, { method: id ? "PATCH" : "POST", body });

// ── the owner and the partners: profit shares, payments, money in and out (docs/FINANCE_EQUITY.md §8–§10) ────────────
export type PartnerRole = "OWNER" | "WORKING" | "INVESTOR";
export type PaymentMethod = "CASH" | "BKASH" | "NAGAD" | "BANK" | "OTHER";
export interface ProfitShareCorrection { kind: "CHANGE" | "CARRIED"; period: string; amount: number; note: string }
export interface ProfitShareRow { id: string; period: string; periodStart: string; periodEnd: string; netProfit: number; sharePct: number; monthShare: number; corrections: ProfitShareCorrection[]; amount: number; carried: number; createdAt: string }
/** From the ledger (partner-statement.service): owed = posted; pending = waiting for approval; available = payable now. */
export interface PartnerBalances {
  asOf: string; postedPayable: number; pendingCommitments: number; availableToPay: number; overCommitted: boolean;
  finalizedEarnings: number; paymentsCompleted: number; paidInAdvance: number; receivedFromPartner: number; unclassified: number;
  capital: { contributed: number; returned: number; net: number };
}
export interface PartnerShares {
  partnerId: string; number: string; name: string; role: PartnerRole; sharePct: number | null; lossRule: string; confirmed: boolean; confirmedNote: string | null;
  leftOn: string | null; status: "ACTIVE" | "LEFT" | "NO_CURRENT_SHARE";
  shares: ProfitShareRow[]; balances: PartnerBalances; totals: { earned: number; paid: number; owed: number }; waitingMonths: string[];
  runningMonth: { period: string; profitSoFar: number; shareSoFar: number } | null;
}
export type PartnerActivityKind =
  | "PUT_IN" | "PUT_IN_REVERSED" | "CAPITAL_BACK" | "CAPITAL_BACK_REVERSED" | "PROFIT_SHARE" | "SHARE_REVERSED" | "SHARE_CORRECTED" | "CREDITED"
  | "TAKEN_OUT" | "PAID" | "PAYMENT_REVERSED" | "RECEIVED" | "RECEIVED_REVERSED" | "OTHER";
export interface PartnerActivityItem {
  id: string; date: string; entryId: string; description: string; reference: string | null; account: "capital" | "current";
  kind: PartnerActivityKind; class: string; advance: boolean; amount: number; capitalAfter: number; currentAfter: number;
}
export interface PartnerActivity {
  partnerId: string; name: string; role: PartnerRole;
  totals: { putIn: number; capitalBack: number; credited: number; takenOut: number; capital: number; current: number; net: number };
  items: PartnerActivityItem[];
}
export interface OwnerPayout { id: string; reference: string; date: string; amount: number; from: string; paidInto: { id: string; name: string }; taken: string | null }
export const partnerKeys = {
  shares: () => ["finance", "equity", "profit-shares"] as const,
  activity: (id: string) => ["finance", "equity", "activity", id] as const,
  payouts: () => ["finance", "equity", "owner-payouts"] as const,
};
export const getProfitShares = () => apiFetch<{ currency: string; booksStarted: boolean; partners: PartnerShares[] }>(`${BASE}/equity/profit-shares`);
export const runProfitShares = (through?: string) => apiFetch<{ shared: Array<{ partner: string; period: string; amount: number }> }>(`${BASE}/equity/profit-shares/run`, { method: "POST", body: through ? { through } : {} });
export const getPartnerActivity = (id: string) => apiFetch<PartnerActivity>(`${BASE}/equity/partners/${id}/activity`);
export const payPartner = (id: string, body: { fromFinancialAccountId: string; amount: number; paymentDate?: string; method: PaymentMethod; note?: string | null; advanceReason?: string }, idempotencyKey: string) =>
  apiFetch<{ movement: Movement; replayed: boolean }>(`${BASE}/equity/partners/${id}/pay`, { method: "POST", body, idempotencyKey });
// a month's profit sharing — prepared once the month is closed, verified by a person, posted once — and corrections
export type SharePeriodStatus = "PREPARED" | "VERIFIED" | "POSTED" | "POSTING_FAILED" | "RESTATEMENT_WATCH";
export interface SharePeriodStep { key: string; label: string; status: "DONE" | "TODO" | "NOT_APPLICABLE"; detail: string; href: string; blocking: boolean }
export interface SharePeriod {
  period: string; accountingStatus: "OPEN" | "SOFT_CLOSED" | "CLOSED" | null; status: SharePeriodStatus | null; blocked: boolean; netProfit: number | null;
  readiness: { restatement?: boolean; steps?: SharePeriodStep[]; shares?: Array<{ partnerId: string; name: string; pct: number; share: number }> };
  preparedAt: string | null; verifiedAt: string | null; postedAt: string | null; lastError: string | null;
}
export type AdjustmentKind = "PROFIT_RESTATEMENT_UP" | "PROFIT_RESTATEMENT_DOWN" | "DUPLICATE_POSTING" | "INVALID_POSTING";
export interface ShareAdjustment {
  id: string; partnerId: string; period: string; kind: AdjustmentKind; status: "PROPOSED" | "POSTED" | "REJECTED" | "POLICY_REVIEW";
  amount: number; sharePct: number | null; profitThen: number | null; profitNow: number | null; reason: string; decidedAt: string | null; rejectionReason: string | null; createdAt: string;
}
export interface PartnerStatementSection {
  opening: number; closing: number; ledgerBalance: number; reconciled: boolean; difference: number; totals: Record<string, number>;
  lines: Array<{ id: string; date: string; journalNumber: number | null; description: string; reference: string | null; class: string; advance: boolean; amount: number; balanceAfter: number }>;
}
export const sharePeriodKeys = { all: () => ["finance", "equity", "share-periods"] as const, adjustments: () => ["finance", "equity", "adjustments"] as const, statement: (id: string) => ["finance", "equity", "statement", id] as const };
export const getSharePeriods = () => apiFetch<{ months: SharePeriod[] }>(`${BASE}/equity/share-periods`);
export const sharePeriodAction = (period: string, action: "prepare" | "verify" | "post" | "retry", body: Record<string, unknown> = {}) =>
  apiFetch<SharePeriod & { shared?: Array<{ partner: string; amount: number }> }>(`${BASE}/equity/share-periods/${period}/${action}`, { method: "POST", body });
export const getAdjustments = () => apiFetch<{ adjustments: ShareAdjustment[] }>(`${BASE}/equity/adjustments`);
export const detectAdjustments = () => apiFetch<{ adjustments: ShareAdjustment[] }>(`${BASE}/equity/adjustments/detect`, { method: "POST", body: {} });
export const decideAdjustment = (id: string, decision: "approve" | "reject", reason?: string) =>
  apiFetch<ShareAdjustment>(`${BASE}/equity/adjustments/${id}/${decision}`, { method: "POST", body: decision === "reject" ? { reason } : {} });
export const getPartnerStatement = (id: string) => apiFetch<{ partnerId: string; name: string; from: string; to: string; current: PartnerStatementSection; capital: PartnerStatementSection }>(`${BASE}/equity/partners/${id}/statement`);
export const partnerCapital = (id: string, body: { kind: "CONTRIBUTE" | "RETURN"; financialAccountId: string; amount: number; date?: string; method?: PaymentMethod; note?: string | null }, idempotencyKey: string) =>
  apiFetch<{ movement: Movement; replayed: boolean }>(`${BASE}/equity/partners/${id}/capital`, { method: "POST", body, idempotencyKey });
export const ownerMoney = (body: { kind: "INVEST" | "WITHDRAW"; financialAccountId: string; amount: number; date?: string; method?: PaymentMethod; note?: string | null }, idempotencyKey: string) =>
  apiFetch<{ movement: Movement; replayed: boolean }>(`${BASE}/equity/owner/money`, { method: "POST", body, idempotencyKey });
export const getOwnerPayouts = () => apiFetch<{ payouts: OwnerPayout[] }>(`${BASE}/equity/owner/payouts`);
export const markPayoutsTaken = (settlementIds: string[]) => apiFetch<{ taken: Array<{ settlementId: string; status: string }> }>(`${BASE}/equity/owner/payouts-taken`, { method: "POST", body: { settlementIds } });

// ── expenses from a file (docs/FINANCE_EXPENSES.md §6) ────────────────────────────────────────────────────────────────
export interface ExpenseImportRow {
  line: number; date: string | null; category: { id: string; code: string; name: string } | null; amount: number | null;
  paidFrom: { kind: "ACCOUNT"; id: string; name: string } | { kind: "OWNER"; funding: "REIMBURSE" | "CAPITAL"; cashAccountId: string } | null;
  payee: string | null; description: string; reference: string | null; status: "OK" | "DUPLICATE" | "PROBLEM"; problem: string | null;
}
export interface ExpenseImportPreview { fileKey: string; rows: ExpenseImportRow[]; totals: { ok: number; duplicates: number; problems: number; amount: number } }
export const previewExpenseImport = (csv: string) => apiFetch<ExpenseImportPreview>(`${BASE}/expenses/import/preview`, { method: "POST", body: { csv } });
export const commitExpenseImport = (csv: string, includeDuplicates: boolean) =>
  apiFetch<{ recorded: number; failed: number; skipped: number; results: Array<{ line: number; status: "RECORDED" | "FAILED"; problem?: string }> }>(`${BASE}/expenses/import/commit`, { method: "POST", body: { csv, includeDuplicates } });
/** A new expense category: a postable expense account of the chart, numbered after the last one. */
export const createExpenseCategory = (body: { code: string; name: string; parentId: string | null }) =>
  apiFetch<ChartAccount>(`${BASE}/accounts`, { method: "POST", body: { ...body, type: "EXPENSE", isPostable: true } });
