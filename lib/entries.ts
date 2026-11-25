import { syncJobInvoice } from "./job-invoice";
import type { PoolClient } from "pg";
import { z } from "zod";
import type { Member } from "./auth";
import { supportsAdditionalCost, advanceAllocations, partyAdvanceSources, businessToday, documentTypes, parseAmount, paymentMethods, type Allocation, type Entry, type JournalLine, type Kind } from "./domain";
import { pool, transaction } from "./db";
import { postEntry, reverseEntry } from "./ledger";
import { savePayroll } from "./payroll";
import { canCreate, canEdit, canRead, canReopen, canReview } from "./permissions";
import { parseImportDeclaration, validateImportDeclaration } from "./customs";

const uuid = z.uuid();
const date = z.iso.date();
const textField = (form: FormData, key: string, max = 500) => z.string().trim().max(max).parse(form.get(key) ?? "");
const optionalId = (form: FormData, key: string) => {
  const value = textField(form, key);
  return value ? uuid.parse(value) : null;
};

function journalLines(form: FormData): JournalLine[] {
  return form.getAll("line_account").flatMap((account, index) => {
    const debit = String(form.getAll("line_debit")[index] || "").trim();
    const credit = String(form.getAll("line_credit")[index] || "").trim();
    if (!account && !debit && !credit) return [];
    return [{ account: uuid.parse(account), debit: parseAmount(debit || "0"), credit: parseAmount(credit || "0") }];
  });
}

function allocationLines(form: FormData): Allocation[] {
  const rows = form.getAll("allocation_target").flatMap((target, index) => {
    const amount = String(form.getAll("allocation_amount")[index] ?? "").trim();
    return target || amount ? [{ target: uuid.parse(target), amount: parseAmount(amount) }] : [];
  });
  if (new Set(rows.map(row => row.target)).size !== rows.length) throw new Error("Allocate each invoice or bill at most once.");
  return rows;
}

async function entryDetails(client: PoolClient, form: FormData, kind: Kind, member: Member, existing?: Entry) {
  const subtype = textField(form, "subtype") || null;
  const types = (documentTypes as Partial<Record<Kind, string[]>>)[kind];
  if (subtype && !types?.includes(subtype)) throw new Error("Choose a valid document type.");
  const entryDate = date.parse(textField(form, "entry_date") || businessToday());
  if (kind === "payroll" && !entryDate.endsWith("-01")) throw new Error("Use the first day of the payroll month.");
  const jobId = kind === "job" ? null : optionalId(form, "job_id");
  const partyId = optionalId(form, "party_id");
  const sourceId = optionalId(form, "source_id");
  if (sourceId && !(kind === "settlement" || subtype === "Staff Advance Refund" || partyAdvanceSources[subtype ?? ""] ||
      kind === "bill" || kind === "petty_cash" || (kind === "voucher" && subtype === "Direct Job Expense"))) {
    throw new Error("This document type does not support a source entry.");
  }
  let employeeId = optionalId(form, "employee_id");
  let dueDate = textField(form, "due_on");
  const details: Entry["details"] = {};
  const baseAmount = parseAmount(textField(form, "amount") || "0");
  const additionalCost = parseAmount(textField(form, "additional_cost") || "0");
  if (!supportsAdditionalCost(kind, subtype) && BigInt(additionalCost) !== 0n) throw new Error("Additional cost is available only for expense entries.");
  if (supportsAdditionalCost(kind, subtype)) {
    details.baseAmount = baseAmount;
    details.additionalCost = additionalCost;
  }
  if (jobId) {
    const { rowCount } = await client.query("SELECT id FROM entries WHERE id = $1 AND kind = 'job'", [jobId]);
    if (!rowCount) throw new Error("Choose a valid job.");
  }
  if (partyId) {
    const { rows: [party] } = await client.query<{ kind: string; terms_days: number }>(
      "SELECT kind, terms_days FROM parties WHERE id = $1 AND active", [partyId],
    );
    const expectedKind = kind === "bill" || ["Supplier Bill Payment", "Supplier Advance", "Supplier Refund", "Supplier Advance Allocation"].includes(subtype ?? "")
      ? "supplier" : ["job", "invoice"].includes(kind) || ["Client Invoice Payment", "Client Advance", "Client Refund", "Client Advance Allocation"].includes(subtype ?? "")
        ? "client" : undefined;
    if (!party || (expectedKind && party.kind !== expectedKind)) throw new Error("Choose an active client or supplier of the correct type.");
    if (kind === "invoice" || kind === "bill") {
      const { rows: [row] } = await client.query<{ due_on: string }>("SELECT $1::date + $2::int AS due_on", [entryDate, party.terms_days]);
      dueDate = row.due_on;
    }
  }
  if (kind === "job") {
    if(subtype !== "Import") throw new Error("New job entry currently supports Sri Lanka imports only.");
    details.shipment = textField(form, "shipment");
    details.customs = textField(form, "customs");
    details.importDeclaration = parseImportDeclaration(form.get("import_declaration"));
    if(form.get("intent")==="create")validateImportDeclaration(details.importDeclaration);
  }
  if (kind === "transport") {
    details.route = textField(form, "route");
    details.billable = form.get("billable") === "on";
  }
  if (kind === "receipt" || kind === "voucher") {
    details.method = advanceAllocations.includes(subtype ?? "") ? "" : textField(form, "method");
    if (details.method && !paymentMethods.includes(details.method)) throw new Error("Choose a valid payment method.");
    details.reference = textField(form, "reference");
    details.allocation = allocationLines(form);
  }
  if (kind === "invoice") {
    details.generatedInvoice = existing?.details.generatedInvoice;
    const sources = existing?.details.invoiceLines?.filter(line => line.source) ?? [];
    details.invoiceLines = [...sources, ...form.getAll("charge_description").flatMap((description, index) => {
      const amount = String(form.getAll("charge_amount")[index] ?? "").trim();
      if (!String(description).trim() && !amount) return [];
      return [{ description: z.string().trim().min(1).max(500).parse(description), amount: parseAmount(amount) }];
    })];
  }
  if (kind === "journal") details.lines = journalLines(form);
  if (kind === "leave") {
    const { rows: [employee] } = await client.query<{ id: string }>(
      "SELECT id FROM employees WHERE email = $1 AND ended_on IS NULL", [existing?.creator ?? member.email],
    );
    if (!employee) throw new Error("Ask HR to link your login to an employee record.");
    employeeId = employee.id;
    const last = textField(form, "leave_end");
    if (last) {
      details.leave_end = date.parse(last);
      const { rows: [span] } = await client.query<{ days: number }>(
        "SELECT $1::date - $2::date + 1 AS days", [details.leave_end, entryDate],
      );
      if (span.days < 1 || span.days > 366) throw new Error("Choose an end date within one year of the start date.");
      details.leave_days = span.days;
    }
  }
  return {
    title: z.string().min(1, "Enter a title.").parse(textField(form, "title", 160)),
    subtype, entryDate, jobId, partyId, employeeId, sourceId,
    dueDate: dueDate ? date.parse(dueDate) : null,
    amount: kind === "invoice" && (details.generatedInvoice || details.invoiceLines?.length) ? (details.invoiceLines ?? []).reduce((sum,line) => sum + BigInt(line.amount),0n).toString() : (BigInt(baseAmount) + BigInt(additionalCost)).toString(),
    notes: textField(form, "notes", 4000),
    details,
  };
}

export async function getEntry(id: string, member: Member) {
  if (!uuid.safeParse(id).success) return undefined;
  const { rows: [entry] } = await pool.query<Entry>("SELECT * FROM entries WHERE id = $1", [id]);
  return entry && canRead(member, entry.kind, entry.creator) ? entry : undefined;
}

async function lockedEntry(client: PoolClient, id: string) {
  const { rows: [entry] } = await client.query<Entry>("SELECT * FROM entries WHERE id = $1 FOR UPDATE", [uuid.parse(id)]);
  if (!entry) throw new Error("Record unavailable.");
  return entry;
}

export async function audit(client: PoolClient, entry: Entry, actor: string, action: string, reason = "", snapshot?: Entry) {
  await client.query(
    "INSERT INTO audit_events(entry_id,actor,action,revision,reason,snapshot) VALUES ($1,$2,$3,$4,$5,$6)",
    [entry.id, actor, action, entry.revision, reason || null, snapshot ?? null],
  );
}

export async function saveEntry(kind: Kind, member: Member, form: FormData, id?: string) {
  if (!canCreate(member, kind)) throw new Error("You do not have permission to create this record.");
  return transaction(async client => {
    const current = id ? await lockedEntry(client, id) : undefined;
    if (current && (current.kind !== kind || !canEdit(member, current))) throw new Error("You cannot edit this draft.");
    if (current && current.version !== Number(form.get("version"))) throw new Error("Reload the record before editing again.");
    const fields = await entryDetails(client, form, kind, member, current);
    if (current && current.job_id !== fields.jobId) throw new Error("An existing record stays with its original job.");
    if (kind === "payroll" && current && current.entry_date !== fields.entryDate) throw new Error("Create a new payroll run for another month.");
    const params = [
      fields.title, fields.subtype, fields.entryDate, fields.jobId, fields.partyId,
      fields.employeeId, fields.sourceId, fields.dueDate, fields.amount, fields.notes, fields.details,
    ];
    const sql = current
      ? `UPDATE entries SET title=$1,subtype=$2,entry_date=$3,job_id=$4,party_id=$5,
         employee_id=$6,source_id=$7,due_on=$8,amount=$9,notes=$10,details=$11,
         version=version+1,updated_at=now() WHERE id=$12 RETURNING *`
      : `INSERT INTO entries(title,subtype,entry_date,job_id,party_id,employee_id,source_id,due_on,amount,notes,details,kind,creator)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`;
    const { rows: [entry] } = await client.query<Entry>(sql, [...params, ...(current ? [current.id] : [kind, member.email])]);
    if (kind === "payroll") await savePayroll(client, entry.id, entry.revision, fields.entryDate, form);
    await client.query("INSERT INTO entry_editors VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [entry.id, entry.revision, member.email]);
    await audit(client, entry, member.email, current ? "Edited draft" : "Created draft");
    if (kind === "job") await syncJobInvoice(client, entry.id, member.email);
    return entry.id;
  });
}

async function readyToSubmit(client: PoolClient, entry: Entry) {
  if(entry.kind === "job" && entry.subtype === "Import")validateImportDeclaration(entry.details.importDeclaration);
  if (Object.hasOwn(documentTypes, entry.kind) && !entry.subtype) throw new Error("Select a document type before submitting.");
  if (["job", "invoice", "bill"].includes(entry.kind) && !entry.party_id) throw new Error("Select a client or supplier.");
  if (["receipt", "voucher", "invoice", "bill", "transport", "petty_cash", "settlement"].includes(entry.kind)
      && BigInt(entry.amount) <= 0n) throw new Error("Enter an amount greater than zero.");
  if (["receipt", "voucher"].includes(entry.kind) && !advanceAllocations.includes(entry.subtype ?? "") && !entry.details.method) throw new Error("Choose a payment method.");
  if (partyAdvanceSources[entry.subtype ?? ""] && (!entry.source_id || !entry.party_id)) throw new Error("Choose the party and the advance being allocated or refunded.");
  if (["Client Invoice Payment", "Client Advance", "Client Refund", "Supplier Bill Payment", "Supplier Advance", "Supplier Refund"].includes(entry.subtype ?? "")
      && !entry.party_id) throw new Error("Select the applicable client or supplier.");
  if ((entry.kind === "transport" || entry.subtype === "Direct Job Expense") && !entry.job_id) throw new Error("Link this expense to a job.");
  if ((["Staff Advance / IOU", "Staff Advance Refund", "Staff Reimbursement"].includes(entry.subtype ?? "") || entry.kind === "settlement")
      && !entry.employee_id) throw new Error("Choose an employee.");
  if (entry.subtype === "Staff Advance / IOU" && !entry.due_on) throw new Error("Provide a settlement due date.");
  if ((entry.subtype === "Staff Advance Refund" || entry.kind === "settlement") && !entry.source_id) throw new Error("Select the advance being settled.");
  if (entry.kind === "leave" && !entry.details.leave_days) throw new Error("Provide the last day of leave.");
  if (entry.kind === "payroll" && !entry.details.lines?.length) throw new Error("Select staff and enter positive payroll amounts.");
  if (entry.kind === "journal") {
    const lines = entry.details.lines ?? [];
    const debit = lines.reduce((sum,line) => sum + BigInt(line.debit),0n);
    const credit = lines.reduce((sum,line) => sum + BigInt(line.credit),0n);
    if (lines.length < 2 || debit === 0n || debit !== credit) throw new Error("Enter a balanced journal before submitting.");
  }
  if (entry.job_id) {
    const { rows: [job] } = await client.query<Entry>("SELECT status FROM entries WHERE id = $1 FOR SHARE", [entry.job_id]);
    if (job.status !== "approved") throw new Error("The linked job must be approved first.");
  }
}

async function checkLeave(client: PoolClient, entry: Entry) {
  if (entry.kind !== "leave") return;
  const { rows: [employee] } = await client.query<{ leave_allowance: string }>(
    "SELECT leave_allowance FROM employees WHERE id=$1 FOR UPDATE", [entry.employee_id],
  );
  if (!employee) throw new Error("Employee unavailable.");
  const overlap = await client.query(
    `SELECT 1 FROM entries WHERE kind='leave' AND employee_id=$1 AND status='approved'
     AND entry_date <= $3::date AND (details->>'leave_end')::date >= $2::date LIMIT 1`,
    [entry.employee_id, entry.entry_date, entry.details.leave_end],
  );
  if (overlap.rowCount) throw new Error("The employee already has approved leave on these dates.");
  if (entry.subtype === "Annual") {
    if (entry.entry_date.slice(0, 4) !== entry.details.leave_end?.slice(0, 4)) throw new Error("Submit one annual leave request per calendar year.");
    const { rows: [usage] } = await client.query<{ used: number }>(
      `SELECT coalesce(sum((details->>'leave_days')::int),0)::int AS used FROM entries
       WHERE kind='leave' AND employee_id=$1 AND subtype='Annual' AND status='approved'
         AND extract(year FROM entry_date) = extract(year FROM $2::date)`, [entry.employee_id, entry.entry_date],
    );
    if (usage.used + (entry.details.leave_days ?? 0) > Number(employee.leave_allowance)) throw new Error("This request exceeds the employee’s annual leave balance.");
  }
}

export async function transitionEntry(member: Member, id: string, version: number, action: string, reason: string) {
  return transaction(async client => {
    const entry = await lockedEntry(client, id);
    if (!canRead(member, entry.kind, entry.creator)) throw new Error("Record unavailable.");
    if (entry.version !== version) throw new Error("The record changed. Reload before continuing.");
    let status = entry.status;
    let revision = entry.revision;
    let submitter = entry.submitter;
    let approver = entry.approved_by;
    let snapshot: Entry | undefined;
    let automaticallyFinalized = false;
    if (action === "submit" && canEdit(member, entry)) {
      await readyToSubmit(client, entry);
      status = "submitted";
      submitter = member.email;
      snapshot = entry;
      const {rows:[policy]} = await client.query("SELECT approval_required FROM document_number_settings WHERE kind=$1 FOR SHARE", [entry.kind]);
      if (policy?.approval_required === false) {
        automaticallyFinalized = true;
        await checkLeave(client, entry);
        await postEntry(client, entry, reason);
        status = "approved";
        approver = member.email;
        snapshot = {...entry, status, submitter, approved_by: approver};
        reason = ["Finalized on submission: approval disabled in document settings.", reason].filter(Boolean).join(" ");
      }
    } else if (action === "return" && entry.status === "submitted" && canReview(member, entry.kind)) {
      if (!reason) throw new Error("Enter a reason for returning the entry.");
      status = "draft";
      submitter = null;
    } else if (action === "approve" && entry.status === "submitted" && canReview(member, entry.kind)) {
      const { rowCount } = await client.query(
        "SELECT 1 FROM entry_editors WHERE entry_id=$1 AND revision=$2 AND email=$3",
        [entry.id, entry.revision, member.email],
      );
      if (rowCount || [entry.creator, entry.submitter].includes(member.email)) throw new Error("A different person must approve this entry.");
      await readyToSubmit(client, entry);
      await checkLeave(client, entry);
      await postEntry(client, entry, reason);
      status = "approved";
      approver = member.email;
      snapshot = { ...entry, status, approved_by: approver };
    } else if (action === "reopen" && canReopen(member, entry)) {
      if (!reason) throw new Error("Enter a reason for reopening the entry.");
      await reverseEntry(client, entry);
      status = "draft";
      submitter = null;
      approver = null;
      revision += 1;
      if (entry.kind === "payroll") await client.query(
        `INSERT INTO payroll_rows(entry_id,employee_id,employee_name,base,earnings,deductions,statutory,items,revision)
         SELECT entry_id,employee_id,employee_name,base,earnings,deductions,statutory,items,$3 FROM payroll_rows WHERE entry_id=$1 AND revision=$2`,
        [entry.id, entry.revision, revision],
      );
      snapshot = entry;
    } else {
      throw new Error("This action is unavailable for the current record.");
    }
    await client.query(
      "UPDATE entries SET status=$2, revision=$3, version=version+1, submitter=$4, approved_by=$5, automatically_finalized=$6, updated_at=now() WHERE id=$1",
      [id, status, revision, submitter, approver, automaticallyFinalized],
    );
    await audit(client, entry, member.email, action, reason, snapshot);
    if (entry.job_id && ["bill", "voucher", "transport", "petty_cash", "settlement"].includes(entry.kind)) {
      if (action === "reopen") {
        const used = await client.query(`SELECT 1 FROM entries WHERE kind='invoice' AND job_id=$1 AND status<>'draft'
          AND details->'invoiceLines' @> $2::jsonb`, [entry.job_id, JSON.stringify([{source:entry.source_id ?? entry.id}])]);
        if (used.rowCount) throw new Error("Reopen the client invoice before correcting an invoiced expense.");
      }
      await syncJobInvoice(client, entry.job_id, member.email);
    }
  });
}

export async function advanceJob(member: Member, id: string, version: number) {
  return transaction(async client => {
    const entry = await lockedEntry(client, id);
    if (entry.kind !== "job" || entry.status !== "approved" || entry.version !== version ||
        !(entry.creator === member.email || canReview(member, "job"))) throw new Error("You cannot update this job.");
    const next = { opened: "filed", filed: "cleared", cleared: "closed", closed: undefined }[entry.progress];
    if (!next) return;
    if (next === "closed") {
      await syncJobInvoice(client, entry.id, member.email);
      const pending = await client.query("SELECT 1 FROM entries WHERE job_id=$1 AND kind='invoice' AND status<>'approved'", [entry.id]);
      const issued = await client.query("SELECT 1 FROM entries WHERE job_id=$1 AND kind='invoice' AND status='approved'", [entry.id]);
      if (pending.rowCount || !issued.rowCount) throw new Error("Approve all client invoices before closing this job.");
    }
    await client.query("UPDATE entries SET progress=$2, version=version+1, updated_at=now() WHERE id=$1", [id, next]);
    await audit(client, entry, member.email, `Clearance progress: ${next}`);
  });
}
