"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { has, requireMember } from "@/lib/auth";
import { transaction } from "@/lib/db";
import { parseAmount } from "@/lib/domain";
import type { FormState } from "./actions";

export async function saveCashCount(_: FormState, form: FormData): Promise<FormState> {
  const member = await requireMember("finance","finance_approver");
  try {
    const date = z.iso.date().parse(form.get("date"));
    const amount = parseAmount(String(form.get("amount") || ""));
    const notes = z.string().trim().max(2000).parse(form.get("notes") || "");
    const existingId = form.get("id") ? z.uuid().parse(form.get("id")) : null;
    await transaction(async client => {
      if (existingId) {
        const existing = await client.query("SELECT id FROM cash_counts WHERE id=$1 AND creator=$2 AND status='draft' FOR UPDATE",[existingId,member.email]);
        if (!existing.rowCount) throw new Error("Only your draft cash count can be edited.");
      }
      const { rows: [fund] } = await client.query<{id:string}>("SELECT id FROM accounts WHERE code='1020' AND active");
      if (!fund) throw new Error("The petty cash fund account is unavailable.");
      const { rows: [balance] } = await client.query<{balance:string}>(
        "SELECT coalesce(sum(l.debit-l.credit),0)::text AS balance FROM posting_lines l JOIN postings p ON p.id=l.posting_id WHERE l.account_id=$1 AND p.posted_on<=$2",
        [fund.id,date],
      );
      const values = [fund.id,date,amount,balance.balance,notes,member.email];
      const { rows: [count] } = existingId
        ? await client.query<{id:string}>("UPDATE cash_counts SET account_id=$1,counted_on=$2,counted=$3,expected=$4,notes=$5 WHERE creator=$6 AND id=$7 RETURNING id",[...values,existingId])
        : await client.query<{id:string}>("INSERT INTO cash_counts(account_id,counted_on,counted,expected,notes,creator) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",values);
      await client.query("INSERT INTO audit_events(actor,action,cash_count_id) VALUES ($1,$2,$3)",[member.email,existingId ? "Edited cash count" : "Created cash count",count.id]);
    });
  } catch (error) {
    if (error instanceof Error && !("code" in error)) return {error:error.message};
    return {error:"Could not save the cash count."};
  }
  revalidatePath("/accounts/petty-cash");
  revalidatePath("/approvals");
  revalidatePath("/");
  return {success:"Cash count saved as draft."};
}

export async function reviewCashCount(id: string, _: FormState, form: FormData): Promise<FormState> {
  const member = await requireMember("finance","finance_approver");
  try {
    z.uuid().parse(id);
    const action = z.enum(["submit","approve","return"]).parse(form.get("action"));
    const reason = String(form.get("reason") || "").trim().slice(0,1000);
    await transaction(async client => {
      const {rows:[count]} = await client.query<{status:string;creator:string}>("SELECT status,creator FROM cash_counts WHERE id=$1 FOR UPDATE",[id]);
      if (!count) throw new Error("Cash count unavailable.");
      if (action === "submit") {
        if (count.status !== "draft" || count.creator !== member.email) throw new Error("Only the creator can submit this draft.");
        await client.query("UPDATE cash_counts SET status='submitted' WHERE id=$1",[id]);
      } else {
        if (count.status !== "submitted" || !has(member,"finance_approver") || count.creator === member.email) throw new Error("A separate finance approver must review this count.");
        if (action === "return" && !reason) throw new Error("Enter a reason for returning the count.");
        await client.query("UPDATE cash_counts SET status=$2,approved_by=$3 WHERE id=$1",
          [id,action === "approve" ? "approved" : "draft",action === "approve" ? member.email : null]);
      }
      await client.query("INSERT INTO audit_events(actor,action,reason,cash_count_id) VALUES ($1,$2,$3,$4)",[member.email,"Cash count "+action,reason || null,id]);
    });
  } catch(error) {
    if(error instanceof Error && !("code" in error)) return {error:error.message};
    return {error:"Could not update the count."};
  }
  revalidatePath("/accounts/petty-cash");
  revalidatePath("/approvals");
  revalidatePath("/");
  return {success:"Cash count updated."};
}
