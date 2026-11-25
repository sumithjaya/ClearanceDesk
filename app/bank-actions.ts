"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { transaction } from "@/lib/db";
import { readCsv } from "@/lib/csv";
import { parseAmount } from "@/lib/domain";
import { bankSummary } from "@/lib/bank";
import type { FormState } from "./actions";

function signed(value: string) {
  const negative = value.startsWith("-");
  return (BigInt(parseAmount(negative ? value.slice(1) : value)) * (negative ? -1n : 1n)).toString();
}

export async function importBank(_: FormState, form: FormData): Promise<FormState> {
  const member = await requireMember("finance", "finance_approver");
  try {
    const account = z.uuid().parse(form.get("account"));
    const reference = z.string().trim().min(1).max(120).parse(form.get("reference"));
    const ending = z.iso.date().parse(form.get("ending_on"));
    const opening = signed(String(form.get("opening") || "0"));
    const closing = signed(String(form.get("closing") || "0"));
    const file = form.get("file");
    if (!(file instanceof File) || file.size > 512 * 1024) throw new Error("Choose a CSV file up to 512 KiB.");
    const [header, ...raw] = readCsv(await file.text());
    if (header?.join(",") !== "reference,date,description,amount" || !raw.length) throw new Error("Use the header reference,date,description,amount.");
    const rows = raw.map(row => {
      if (row.length !== 4) throw new Error("Each CSV row must have four columns.");
      return { reference: z.string().min(1).max(120).parse(row[0]), date: z.iso.date().parse(row[1]),
        description: z.string().max(500).parse(row[2]), amount: signed(row[3]) };
    });
    if (rows.some(row => row.date > ending)) throw new Error("Transactions cannot be after the statement ending date.");
    if (rows.some(row => row.amount === "0") || new Set(rows.map(row => row.reference)).size !== rows.length) {
      throw new Error("Each transaction needs a unique reference and a nonzero amount.");
    }
    if (BigInt(opening) + rows.reduce((total,row) => total + BigInt(row.amount),0n) !== BigInt(closing)) {
      throw new Error("Opening balance plus transactions must equal the closing balance.");
    }
    await transaction(async client => {
      const available = await client.query("SELECT id FROM accounts WHERE id=$1 AND class='asset' AND active FOR SHARE", [account]);
      if (!available.rowCount) throw new Error("Select an active bank asset account.");
      const { rows: [statement] } = await client.query<{id:string}>(
        "INSERT INTO bank_statements(account_id,reference,opening,closing,imported_by,ending_on) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
        [account,reference,opening,closing,member.email,ending],
      );
      for (const row of rows) await client.query(
        "INSERT INTO bank_statement_lines(statement_id,transaction_ref,booked_on,description,amount) VALUES ($1,$2,$3,$4,$5)",
        [statement.id,row.reference,row.date,row.description,row.amount],
      );
      await client.query("INSERT INTO audit_events(actor,action,reason) VALUES ($1,'Imported bank statement',$2)", [member.email,reference]);
    });
    revalidatePath("/accounts/bank");
    return { success: "Statement imported. Open it below to match transactions." };
  } catch (error) {
    if (error instanceof Error && !("code" in error)) return { error: error.message };
    return { error: "Import failed. Check whether this statement reference already exists." };
  }
}

export async function reconcileBank(statementId: string, _: FormState, form: FormData): Promise<FormState> {
  const member = await requireMember("finance", "finance_approver");
  try {
    z.uuid().parse(statementId);
    await transaction(async client => {
      const { rows: [statement] } = await client.query<{account_id:string;ending_on:string;finalized_at:Date|null}>(
        "SELECT * FROM bank_statements WHERE id=$1 FOR UPDATE", [statementId],
      );
      if (!statement || statement.finalized_at) throw new Error("This statement is unavailable or already finalized.");
      if (form.get("action") === "finalize") {
        const pending = await client.query("SELECT id FROM bank_statement_lines WHERE statement_id=$1 AND posting_id IS NULL LIMIT 1", [statementId]);
        if (pending.rowCount) throw new Error("Match every statement transaction before finalizing.");
        const summary = await bankSummary(client,statementId);
        if (summary.difference !== "0") throw new Error("The adjusted ledger balance must equal the statement closing balance. Check opening balances and earlier reconciliations.");
        await client.query("UPDATE bank_statements SET finalized_at=now(),finalized_by=$2 WHERE id=$1", [statementId,member.email]);
      } else {
        const line = z.uuid().parse(form.get("line"));
        const chosen = String(form.get("posting") || "");
        let posting: string | null = null;
        let lineNo: number | null = null;
        if (chosen) {
          const pieces = chosen.split("/");
          posting = z.uuid().parse(pieces[0]);
          lineNo = z.coerce.number().int().positive().parse(pieces[1]);
          const match = await client.query(
            `SELECT l.posting_id FROM posting_lines l JOIN postings p ON p.id=l.posting_id JOIN bank_statement_lines b ON b.id=$1
             WHERE b.statement_id=$2 AND l.posting_id=$3 AND l.line_no=$4
               AND l.account_id=$5 AND l.debit-l.credit=b.amount AND p.posted_on <= $6 FOR SHARE OF l`,
            [line,statementId,posting,lineNo,statement.account_id,statement.ending_on],
          );
          if (!match.rowCount) throw new Error("Choose a ledger transaction with the same account and amount.");
        }
        const changed = await client.query(
          "UPDATE bank_statement_lines SET posting_id=$3,line_no=$4 WHERE id=$1 AND statement_id=$2",
          [line,statementId,posting,lineNo],
        );
        if (!changed.rowCount) throw new Error("Statement transaction unavailable.");
      }
      await client.query("INSERT INTO audit_events(actor,action,reason) VALUES ($1,$2,$3)",
        [member.email,form.get("action") === "finalize" ? "Finalized bank statement" : "Updated bank match",statementId]);
    });
    revalidatePath("/accounts/bank");
    return { success: "Reconciliation saved." };
  } catch (error) {
    if (error instanceof Error && !("code" in error)) return { error: error.message };
    return { error: "This ledger transaction has already been matched. Reload and choose another." };
  }
}
