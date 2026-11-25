import { pool } from "./db";
import { has, requireMember } from "./auth";
import { amountInput, businessToday, currency, documentNumber, formatMoney, type Entry, type Kind } from "./domain";

export async function editorProps(kind: Kind, edit?: Entry, selectedJob?: Entry) {
  const member = await requireMember();
  const lookups = ["receipt", "voucher", "invoice", "bill", "transport", "petty_cash", "settlement"].includes(kind);
  const [jobs, parties, employees, sources, accounts, open] = await Promise.all([
    lookups ? pool.query<Entry>("SELECT id,kind,serial,document_number,title,party_id FROM entries WHERE kind='job' ORDER BY serial DESC") : null,
    lookups || kind === "job" ? pool.query<{ id: string; name: string; kind: string }>("SELECT id,name,kind FROM parties WHERE active ORDER BY name") : null,
    ["receipt", "voucher", "settlement"].includes(kind)
      ? pool.query<{ id: string; full_name: string; employee_no: string }>("SELECT id,full_name,employee_no FROM employees WHERE ended_on IS NULL ORDER BY full_name") : null,
    ["receipt","voucher","settlement","bill","petty_cash"].includes(kind)
      ? pool.query<Entry & {remaining:string}>(`SELECT e.id,e.kind,e.serial,e.document_number,e.title,e.party_id,e.subtype,
        (e.amount-coalesce((SELECT sum(c.amount) FROM entries c WHERE c.source_id=e.id AND c.status='approved'),0))::text AS remaining
        FROM entries e WHERE e.status='approved' AND (e.kind='transport' OR (e.kind IN ('receipt','voucher') AND e.subtype IN ('Staff Advance / IOU','Client Advance','Supplier Advance'))) ORDER BY e.serial DESC`) : null,
    kind === "journal" ? pool.query<{ id: string; name: string; code: string }>("SELECT id,name,code FROM accounts WHERE active ORDER BY code") : null,
    ["receipt", "voucher"].includes(kind)
      ? pool.query<Entry & { balance: string }>("SELECT e.*,o.balance::text FROM entries e JOIN open_entries o ON o.id=e.id WHERE o.balance>0 ORDER BY e.due_on") : null,
  ]);
  return {
    kind, currency: currency(), canManageParties: has(member,"finance","finance_approver","admin"),
    initial: {
      id: edit?.id, version: edit?.version, title: edit?.title, subtype: edit?.subtype ?? undefined,
      job: edit?.job_id ?? selectedJob?.id, party: edit?.party_id ?? selectedJob?.party_id ?? undefined, employee: edit?.employee_id ?? undefined,
      source: edit?.source_id ?? undefined, date: edit?.entry_date ?? businessToday(), due: edit?.due_on ?? undefined,
      amount: edit ? amountInput(edit.details.baseAmount ?? edit.amount) : undefined,
      additionalCost: amountInput(edit?.details.additionalCost ?? "0"), notes: edit?.notes, shipment: edit?.details.shipment,
      customs: edit?.details.customs, route: edit?.details.route, billable: edit?.details.billable,
      invoiceLines: edit?.details.invoiceLines?.map(line => ({...line, amount: amountInput(line.amount)})),
      importDeclaration: edit?.details.importDeclaration,
      method: edit?.details.method, reference: edit?.details.reference, leaveEnd: edit?.details.leave_end,
      lines: edit?.details.lines?.map(line => ({ ...line, debit: amountInput(line.debit), credit: amountInput(line.credit) })) ?? [],
      allocations: edit?.details.allocation?.map(line => ({ ...line, amount: amountInput(line.amount) })) ?? [],
    },
    jobs: jobs?.rows.map(item => ({ id: item.id, label: `${documentNumber(item)} · ${item.title}` })) ?? [],
    parties: parties?.rows.map(item => ({ id: item.id, label: item.name, kind: item.kind })) ?? [],
    employees: employees?.rows.map(item => ({ id: item.id, label: `${item.employee_no} · ${item.full_name}` })) ?? [],
    sources: sources?.rows.map(item => ({ id: item.id, label: `${documentNumber(item)} · ${item.title}${item.kind !== "transport" ? ` · Remaining ${formatMoney(item.remaining)}` : ""}`, kind:item.kind, subtype:item.subtype ?? undefined, party:item.party_id ?? undefined })) ?? [],
    accounts: accounts?.rows.map(item => ({ id: item.id, label: `${item.code} · ${item.name}` })) ?? [],
    open: open?.rows.map(item => ({ id: item.id, label: `${documentNumber(item)} · ${formatMoney(item.balance)}`, party: item.party_id ?? undefined, kind: item.kind })) ?? [],
  };
}
