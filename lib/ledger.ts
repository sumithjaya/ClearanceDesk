import type { PoolClient } from "pg";
import { businessToday, partyAdvanceSources, type Entry, type JournalLine } from "./domain";

type Account = { id: string; code: string; class: string; active: boolean };

const paymentAccounts: Record<string, [string, string]> = {
  "Client Invoice Payment": ["cash", "1100"],
  "Client Advance": ["cash", "2100"],
  "Client Advance Allocation": ["2100", "1100"],
  "Supplier Advance Allocation": ["2000", "1150"],
  "Supplier Refund": ["cash", "1150"],
  "Staff Advance Refund": ["cash", "1160"],
  "Other Receipt": ["cash", "4900"],
  "Supplier Bill Payment": ["2000", "cash"],
  "Supplier Advance": ["1150", "cash"],
  "Direct Job Expense": ["5000", "cash"],
  "Operating Expense": ["5200", "cash"],
  "Staff Reimbursement": ["5200", "cash"],
  "Staff Advance / IOU": ["1160", "cash"],
  "Client Refund": ["2100", "cash"],
  "Petty Cash Replenishment": ["1020", "cash"],
};

async function defaultLines(client: PoolClient, entry: Entry): Promise<JournalLine[]> {
  let pair: [string, string] | undefined;
  switch (entry.kind) {
    case "receipt":
    case "voucher":
      pair = paymentAccounts[entry.subtype ?? ""];
      break;
    case "invoice":
      pair = ["1100", "4000"];
      break;
    case "bill":
      pair = [entry.job_id ? "5000" : "5200", "2000"];
      break;
    case "petty_cash":
      pair = [entry.job_id ? "5000" : "5200", "1020"];
      break;
    case "settlement":
      pair = [entry.job_id ? "5000" : "5200", "1160"];
      break;
  }
  if (entry.kind === "journal" || entry.kind === "payroll") return entry.details.lines ?? [];
  if (!pair) throw new Error("Select a document type with a ledger account mapping.");
  if (entry.amount === "0") throw new Error("The amount must be greater than zero.");

  const cash = entry.details.method === "Cash" ? "1000" : "1010";
  const codes = pair.map(code => code === "cash" ? cash : code);
  if (entry.source_id && ["bill","voucher","petty_cash"].includes(entry.kind)) {
    const source = await client.query("SELECT id FROM entries WHERE id=$1 AND kind='transport'", [entry.source_id]);
    if (source.rowCount) codes[0] = "5100";
  }
  const { rows } = await client.query<Account>(
    "SELECT id, code, class, active FROM accounts WHERE code = ANY($1::text[])", [codes],
  );
  const debit = rows.find(account => account.code === codes[0]);
  const credit = rows.find(account => account.code === codes[1]);
  if (!debit || !credit) throw new Error("The posting accounts are missing from the chart of accounts.");
  return [
    { account: debit.id, debit: entry.amount, credit: "0" },
    { account: credit.id, debit: "0", credit: entry.amount },
  ];
}

async function validateLines(client: PoolClient, lines: JournalLine[]) {
  if (lines.length < 2) throw new Error("Add at least two journal lines.");
  let debit = 0n;
  let credit = 0n;
  const accountIds = new Set<string>();
  for (const line of lines) {
    const dr = BigInt(line.debit);
    const cr = BigInt(line.credit);
    if (!((dr > 0n && cr === 0n) || (cr > 0n && dr === 0n))) {
      throw new Error("Each line must have one positive debit or credit.");
    }
    debit += dr;
    credit += cr;
    accountIds.add(line.account);
  }
  if (debit !== credit) throw new Error("Journal debits and credits must balance.");
  if (accountIds.size < 2) throw new Error("Use at least two different ledger accounts.");
  const { rowCount } = await client.query(
    "SELECT id FROM accounts WHERE id = ANY($1::uuid[]) AND active FOR SHARE", [[...accountIds]],
  );
  if (rowCount !== accountIds.size) throw new Error("Choose active ledger accounts.");
}

async function checkCredit(client: PoolClient, entry: Entry, reason: string) {
  const { rows: [party] } = await client.query<{ credit_limit: string }>(
    "SELECT credit_limit FROM parties WHERE id = $1 FOR UPDATE", [entry.party_id],
  );
  if (!party) throw new Error("Choose a client.");
  const { rows: [totals] } = await client.query<{ outstanding: string }>(
    "SELECT coalesce(sum(o.balance),0)::text AS outstanding FROM open_entries o JOIN entries e ON e.id = o.id WHERE e.party_id = $1 AND e.kind = 'invoice'",
    [entry.party_id],
  );
  if (BigInt(totals.outstanding) + BigInt(entry.amount) > BigInt(party.credit_limit) && !reason) {
    throw new Error("The invoice exceeds the client's credit limit. Record a reason to override it.");
  }
}

async function allocate(client: PoolClient, entry: Entry, posting: string) {
  const requiredKind = ["Client Invoice Payment","Client Advance Allocation"].includes(entry.subtype ?? "") ? "invoice"
    : ["Supplier Bill Payment","Supplier Advance Allocation"].includes(entry.subtype ?? "") ? "bill" : undefined;
  const allocations = entry.details.allocation ?? [];
  if (!requiredKind) {
    if (allocations.length) throw new Error("Allocations require an invoice or bill payment type.");
    return;
  }
  if (allocations.reduce((sum, row) => sum + BigInt(row.amount), 0n) !== BigInt(entry.amount)) {
    throw new Error("Allocate the full payment amount to open documents.");
  }
  const sorted = [...allocations].sort((a, b) => a.target.localeCompare(b.target));
  for (const part of sorted) {
    const { rows: [target] } = await client.query<Entry>("SELECT * FROM entries WHERE id = $1 FOR UPDATE", [part.target]);
    if (!target || target.kind !== requiredKind || target.status !== "approved" || target.party_id !== entry.party_id) {
      throw new Error("Choose approved open documents for the same client or supplier.");
    }
    const { rows: [open] } = await client.query<{ balance: string }>(
      "SELECT balance::text FROM open_entries WHERE id = $1", [target.id],
    );
    if (!open || BigInt(part.amount) <= 0n || BigInt(part.amount) > BigInt(open.balance)) {
      throw new Error("An allocation exceeds the current outstanding amount.");
    }
    await client.query("INSERT INTO allocations VALUES ($1,$2,$3)", [posting, target.id, part.amount]);
  }
}

async function checkAdvance(client: PoolClient, entry: Entry) {
  const sourceType = partyAdvanceSources[entry.subtype ?? ""];
  if (sourceType) {
    const {rows:[source]} = await client.query<Entry>("SELECT * FROM entries WHERE id=$1 FOR UPDATE",[entry.source_id]);
    if (!source || source.status !== "approved" || source.subtype !== sourceType ||
        source.kind !== (sourceType === "Client Advance" ? "receipt" : "voucher") || !entry.party_id || source.party_id !== entry.party_id) {
      throw new Error("Select an approved advance for the same client or supplier.");
    }
    if (entry.entry_date < source.entry_date) throw new Error("An advance cannot be used before its receipt or payment date.");
    const {rows:[used]} = await client.query<{amount:string}>(
      "SELECT coalesce(sum(amount),0)::text AS amount FROM entries WHERE source_id=$1 AND status='approved' AND subtype=ANY($2::text[])",
      [source.id,Object.keys(partyAdvanceSources)]);
    if (BigInt(used.amount)+BigInt(entry.amount) > BigInt(source.amount)) throw new Error("The allocation or refund exceeds the remaining advance balance.");
    return;
  }
  if (entry.kind !== "settlement" && entry.subtype !== "Staff Advance Refund") return;
  const { rows: [source] } = await client.query<Entry>("SELECT * FROM entries WHERE id = $1 FOR UPDATE", [entry.source_id]);
  if (!source || source.kind !== "voucher" || source.subtype !== "Staff Advance / IOU" ||
      source.status !== "approved" || source.employee_id !== entry.employee_id) {
    throw new Error("Choose an approved advance for this employee.");
  }
  const { rows: [totals] } = await client.query<{ settled: string }>(
    "SELECT coalesce(sum(amount),0)::text AS settled FROM entries WHERE source_id = $1 AND status = 'approved' AND (kind = 'settlement' OR subtype = 'Staff Advance Refund')",
    [source.id],
  );
  if (BigInt(totals.settled) + BigInt(entry.amount) > BigInt(source.amount)) {
    throw new Error("This settlement exceeds the advance balance. Record excess as a staff reimbursement.");
  }
}

export async function postEntry(client: PoolClient, entry: Entry, reason: string) {
  if (["job", "transport", "leave"].includes(entry.kind)) return;
  if (entry.source_id && (["bill","petty_cash"].includes(entry.kind) || (entry.kind === "voucher" && entry.subtype === "Direct Job Expense"))) {
    const { rows:[source] } = await client.query<Entry>("SELECT * FROM entries WHERE id=$1 FOR UPDATE",[entry.source_id]);
    if (!source || source.kind !== "transport" || source.status !== "approved" || source.job_id !== entry.job_id ||
        source.party_id !== entry.party_id || BigInt(source.amount) !== BigInt(entry.amount)) {
      throw new Error("Link an approved transport expense with the same job, party and amount.");
    }
    const recorded = await client.query("SELECT id FROM entries WHERE source_id=$1 AND status='approved' AND kind IN ('bill','voucher','petty_cash') LIMIT 1",[source.id]);
    if (recorded.rowCount) throw new Error("This transport expense already has an approved financial document.");
  }
  if (entry.kind === "invoice") await checkCredit(client, entry, reason);
  await checkAdvance(client, entry);
  const lines = await defaultLines(client, entry);
  await validateLines(client, lines);
  const { rows: [posting] } = await client.query<{ id: string }>(
    "INSERT INTO postings(entry_id,revision,posted_on) VALUES ($1,$2,$3) RETURNING id",
    [entry.id, entry.revision, entry.entry_date],
  );
  for (const [index, line] of lines.entries()) {
    await client.query("INSERT INTO posting_lines VALUES ($1,$2,$3,$4,$5)",
      [posting.id, index + 1, line.account, line.debit, line.credit]);
  }
  await allocate(client, entry, posting.id);
}

export async function reverseEntry(client: PoolClient, entry: Entry) {
  if (entry.kind === "transport") {
    const recorded = await client.query("SELECT id FROM entries WHERE source_id=$1 AND status='approved' LIMIT 1",[entry.id]);
    if (recorded.rowCount) throw new Error("Reopen the linked financial document before correcting this transport expense.");
  }
  if (entry.kind === "invoice" || entry.kind === "bill") {
    const { rows: [open] } = await client.query<{ balance: string }>(
      "SELECT balance::text FROM open_entries WHERE id = $1", [entry.id],
    );
    if (open && BigInt(open.balance) !== BigInt(entry.amount)) {
      throw new Error("Reopen the allocated payments before correcting this invoice or bill.");
    }
  }
  if (["Staff Advance / IOU","Client Advance","Supplier Advance"].includes(entry.subtype ?? "")) {
    const { rowCount } = await client.query("SELECT id FROM entries WHERE source_id = $1 AND status = 'approved' LIMIT 1", [entry.id]);
    if (rowCount) throw new Error("Reopen linked settlements and refunds before correcting this advance.");
  }
  const { rows: [prior] } = await client.query<{ id: string }>(
    "SELECT id FROM postings WHERE entry_id = $1 AND revision = $2 AND reversal_of IS NULL",
    [entry.id, entry.revision],
  );
  if (!prior) return;
  const { rows: [reversal] } = await client.query<{ id: string }>(
    "INSERT INTO postings(entry_id,revision,posted_on,reversal_of) VALUES ($1,$2,$3,$4) RETURNING id",
    [entry.id, entry.revision, businessToday(), prior.id],
  );
  await client.query(
    "INSERT INTO posting_lines SELECT $1, line_no, account_id, credit, debit FROM posting_lines WHERE posting_id = $2",
    [reversal.id, prior.id],
  );
}
