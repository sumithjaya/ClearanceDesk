export const kinds = {
  job: { label: "Job", plural: "Job Register", prefix: "JOB" },
  receipt: { label: "Receipt", plural: "Receipts", prefix: "RCT" },
  voucher: { label: "Payment Voucher", plural: "Payment Vouchers", prefix: "PV" },
  invoice: { label: "Client Invoice", plural: "Client Invoices", prefix: "INV" },
  bill: { label: "Supplier Bill", plural: "Supplier Bills", prefix: "BILL" },
  transport: { label: "Transport Expense", plural: "Transport Expenses", prefix: "TRN" },
  petty_cash: { label: "Petty Cash Voucher", plural: "Petty Cash Vouchers", prefix: "PC" },
  settlement: { label: "IOU Settlement", plural: "IOU Settlements", prefix: "STL" },
  journal: { label: "Journal Entry", plural: "Journal Entries", prefix: "JRN" },
  leave: { label: "Leave Request", plural: "Leave Requests", prefix: "LV" },
  payroll: { label: "Payroll Run", plural: "Payroll Runs", prefix: "PAY" },
} as const;

export type Kind = keyof typeof kinds;
export function supportsAdditionalCost(kind: Kind, subtype?: string | null) {
  return ["bill", "transport", "petty_cash", "settlement"].includes(kind) ||
    (kind === "voucher" && ["Direct Job Expense", "Operating Expense", "Staff Reimbursement"].includes(subtype ?? ""));
}
export type Status = "draft" | "submitted" | "approved";
export const jobProgress = ["opened", "filed", "cleared", "closed"] as const;
export type Progress = typeof jobProgress[number];

export const documentTypes = {
  job: ["Import", "Export"],
  receipt: ["Client Invoice Payment", "Client Advance", "Client Advance Allocation", "Supplier Refund", "Staff Advance Refund", "Other Receipt"],
  voucher: [
    "Supplier Bill Payment", "Supplier Advance", "Supplier Advance Allocation", "Direct Job Expense", "Operating Expense",
    "Staff Reimbursement", "Staff Advance / IOU", "Client Refund", "Petty Cash Replenishment",
  ],
  transport: ["Haulage", "Pickup or Delivery", "Fuel", "Tolls", "Parking"],
  petty_cash: ["Expense"],
  leave: ["Annual", "Other"],
} satisfies Partial<Record<Kind, string[]>>;

export const paymentMethods = ["Cash", "Bank Transfer", "Cheque", "Card", "Other"];
export const advanceAllocations = ["Client Advance Allocation", "Supplier Advance Allocation"];
export const partyAdvanceSources: Record<string,string> = {
  "Client Advance Allocation":"Client Advance", "Client Refund":"Client Advance",
  "Supplier Advance Allocation":"Supplier Advance", "Supplier Refund":"Supplier Advance",
};

export type Entry = {
  id: string;
  serial: string;
  document_number?: string;
  kind: Kind;
  job_id: string | null;
  party_id: string | null;
  employee_id: string | null;
  source_id: string | null;
  creator: string;
  submitter: string | null;
  approved_by: string | null;
  automatically_finalized?: boolean;
  status: Status;
  progress: Progress;
  revision: number;
  version: number;
  title: string;
  subtype: string | null;
  entry_date: string;
  due_on: string | null;
  amount: string;
  notes: string;
  payment_hold: boolean;
  details: {
    baseAmount?: string;
    additionalCost?: string;
    invoiceLines?: InvoiceLine[];
    generatedInvoice?: boolean;
    shipment?: string;
    customs?: string;
    importDeclaration?: import("./customs-fields").ImportDeclaration;
    route?: string;
    billable?: boolean;
    method?: string;
    reference?: string;
    leave_end?: string;
    leave_days?: number;
    lines?: JournalLine[];
    allocation?: Allocation[];
    credit_override?: string;
  };
};

export type JournalLine = { account: string; debit: string; credit: string };
export type Allocation = { target: string; amount: string };

export function documentNumber(entry: Pick<Entry, "kind" | "serial" | "document_number">) {
  return entry.document_number || `${kinds[entry.kind].prefix}-${String(entry.serial).padStart(6, "0")}`;
}

export function isKind(input: string): input is Kind {
  return Object.hasOwn(kinds, input);
}

export function currency() {
  return process.env.AGENCY_CURRENCY || "LKR";
}

function moneyFormat() {
  return new Intl.NumberFormat("en", { style: "currency", currency: currency() });
}

export function minorUnitDigits() {
  return moneyFormat().resolvedOptions().maximumFractionDigits ?? 2;
}

export function parseAmount(value: string): string {
  const match = /^(\d{1,12})(?:\.(\d+))?$/.exec(value.trim());
  const digits = minorUnitDigits();
  if (!match || (match[2]?.length ?? 0) > digits) throw new Error("Enter a valid amount in the agency currency.");
  return BigInt(match[1] + (match[2] || "").padEnd(digits, "0")).toString();
}

export function amountInput(value: string) {
  const digits = minorUnitDigits();
  if (!digits) return value;
  const padded = value.padStart(digits + 1, "0");
  return `${padded.slice(0, -digits)}.${padded.slice(-digits)}`;
}

export function formatMoney(value: string | number | bigint) {
  const fractionDigits = minorUnitDigits();
  const integer = BigInt(value);
  const scale = BigInt(10 ** fractionDigits);
  const magnitude = integer < 0n ? -integer : integer;
  const formatted = moneyFormat().formatToParts(integer < 0n ? -(magnitude / scale) || -0 : magnitude / scale);
  return formatted.map(part =>
    part.type === "fraction" ? (magnitude % scale).toString().padStart(fractionDigits, "0") : part.value,
  ).join("");
}

export function businessToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: process.env.AGENCY_TIMEZONE || "Asia/Colombo",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

export type InvoiceLine = { description: string; amount: string; source?: string };

export function invoicePaymentStatus(entry: Pick<Entry, "status" | "due_on" | "amount">, balance?: string) {
  if (entry.status !== "approved" || balance === undefined) return "Pending";
  if (BigInt(balance) === 0n) return "Paid";
  if (entry.due_on && entry.due_on < businessToday()) return "Overdue";
  return "Due";
}
