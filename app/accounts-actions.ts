"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { transaction } from "@/lib/db";
import type { FormState } from "./actions";

export const saveAccount = async (id: string | undefined, _: FormState, form: FormData): Promise<FormState> => {
  const member = await requireMember("finance", "finance_approver");
  const values = z.object({
    code: z.string().trim().min(1).max(30).regex(/^[\w.-]+$/),
    name: z.string().trim().min(1).max(160),
    class: z.enum(["asset", "liability", "equity", "income", "expense"]),
  }).safeParse(Object.fromEntries(form));
  if (!values.success || (id && !z.uuid().safeParse(id).success)) return { error: "Enter a valid account code, name, and class." };
  const { code, name, class: category } = values.data;
  const active = form.get("active") === "on";
  try {
    await transaction(async client => {
      if (id) {
        const { rows: [current] } = await client.query<{ code: string; class: string }>("SELECT code,class FROM accounts WHERE id=$1 FOR UPDATE", [id]);
        if (!current) throw new Error("Account unavailable.");
        const used = await client.query("SELECT 1 FROM posting_lines WHERE account_id=$1 LIMIT 1", [id]);
        if (used.rowCount && (code !== current.code || category !== current.class)) {
          throw new Error("A posted account keeps its original code and class.");
        }
        if (["1000","1010","1020","1100","1150","1160","2000","2100","2200","2210","3000","4000","4900","5000","5100","5200","5300"].includes(current.code)
            && (!active || code !== current.code || category !== current.class)) {
          throw new Error("Keep system posting accounts active with their original code and class.");
        }
        await client.query("UPDATE accounts SET code=$2,name=$3,class=$4,active=$5 WHERE id=$1", [id, code, name, category, active]);
      } else {
        const added = await client.query("INSERT INTO accounts(code,name,class,active) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING",
          [code, name, category, active]);
        if (!added.rowCount) throw new Error("This account code is already in use.");
      }
      await client.query("INSERT INTO audit_events(actor,action,reason) VALUES ($1,$2,$3)", [member.email, id ? "Updated account" : "Created account", code]);
    });
  } catch (error) {
    if (error instanceof Error && !("code" in error)) return { error: error.message };
    console.error("Account update failed", error);
    return { error: "Could not save the account. Check whether the code is already in use." };
  }
  revalidatePath("/accounts", "layout");
  return { success: "Account saved." };
};
