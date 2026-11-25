import { has, type Member } from "./auth";
import type { Entry, Kind } from "./domain";

const finance = ["finance", "finance_approver"] as const;
const hr = ["hr", "hr_approver"] as const;
const payroll = ["payroll", "payroll_approver"] as const;

export function canRead(member: Member, kind: Kind, creator?: string) {
  if (kind === "payroll") return has(member, ...payroll);
  if (kind === "leave") return creator === undefined || creator === member.email || has(member, ...hr);
  if (["journal", "petty_cash", "settlement", "invoice", "bill"].includes(kind)) return has(member, ...finance);
  return true;
}

export function canCreate(member: Member, kind: Kind) {
  if (kind === "payroll") return has(member, ...payroll);
  if (["journal", "petty_cash", "settlement", "invoice", "bill"].includes(kind)) return has(member, ...finance);
  return true;
}

export function canReview(member: Member, kind: Kind) {
  if (kind === "job" || kind === "transport") return has(member, "approver");
  if (kind === "leave") return has(member, "hr_approver");
  if (kind === "payroll") return has(member, "payroll_approver");
  return has(member, "finance_approver");
}

export function canEdit(member: Member, entry: Entry) {
  return entry.status === "draft" && canCreate(member, entry.kind) && (
    (entry.kind === "invoice" && entry.details.generatedInvoice) || entry.creator === member.email || (entry.revision > 1 && has(member, "admin"))
  );
}

export function canReopen(member: Member, entry: Entry) {
  return entry.status === "approved" && has(member, "admin") && canReview(member, entry.kind);
}
