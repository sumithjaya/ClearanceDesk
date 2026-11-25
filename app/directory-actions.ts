"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { FormState } from "./actions";
import { requireMember, roles } from "@/lib/auth";
import { pool, transaction } from "@/lib/db";
import { parseAmount } from "@/lib/domain";

export async function saveParty(kind: "client" | "supplier", id: string | undefined, _: FormState, form: FormData): Promise<FormState> {
  const member = await requireMember("finance", "finance_approver", "admin");
  const result = z.object({
    name: z.string().trim().min(1).max(160),
    email: z.union([z.email(), z.literal("")]),
    phone: z.string().trim().max(100),
    address: z.string().trim().max(500),
    terms: z.coerce.number().int().min(0).max(365),
  }).safeParse(Object.fromEntries(form));
  if (!result.success || (id && !z.uuid().safeParse(id).success)) return { error: "Check the name, email and payment terms." };
  const { name, email, phone, address, terms } = result.data;
  let limit: string;
  try {
    limit = kind === "client" ? parseAmount(String(form.get("credit") || "0")) : "0";
  } catch {
    return { error: "Enter a valid credit limit." };
  }
  await transaction(async client => {
    const values = [kind, name, email || null, phone, address, limit, terms, form.get("pause") === "on"];
    if (id) {
      await client.query(
        "UPDATE parties SET name=$2,email=$3,phone=$4,address=$5,credit_limit=$6,terms_days=$7,reminders_paused=$8 WHERE kind=$1 AND id=$9",
        [...values, id],
      );
    } else {
      await client.query("INSERT INTO parties(kind,name,email,phone,address,credit_limit,terms_days,reminders_paused) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", values);
    }
    await client.query("INSERT INTO audit_events(actor,action,reason) VALUES ($1,$2,$3)", [member.email, id ? "Updated party" : "Created party", name]);
  });
  revalidatePath("/parties", "layout");
  return { success: "Saved." };
}

export async function saveUser(editing: string | undefined, _: FormState, form: FormData): Promise<FormState> {
  const member = await requireMember("admin");
  const result = z.object({
    email: z.email(), name: z.string().trim().min(1).max(100), roles: z.array(z.enum(roles)).min(1),
  }).safeParse({ email: editing || String(form.get("email") || "").trim().toLowerCase(), name: form.get("name"), roles: form.getAll("roles") });
  if (!result.success) return { error: "Enter a name and email, and choose at least one role." };
  const active = form.get("active") === "on";
  const { email, name, roles: newRoles } = result.data;
  const password = String(form.get("password") || "");
  if ((!editing || password) && (password.length < 12 || password.length > 128)) {
    return { error: "Enter a password between 12 and 128 characters." };
  }
  const passwordHash = password ? await hashPassword(password) : null;
  try {
    await transaction(async client => {
      await client.query("SELECT pg_advisory_xact_lock(21348153)");
      if (editing) {
        const updated = await client.query("UPDATE members SET name=$2,roles=$3,active=$4 WHERE email=$1", [email,name,newRoles,active]);
        if (!updated.rowCount) throw new Error("User unavailable.");
      } else {
        const updated = await client.query(
          "INSERT INTO members(email,name,roles,active) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [email,name,newRoles,active],
        );
        if (!updated.rowCount) throw new Error("This email is already registered.");
      }
      const admin = await client.query("SELECT 1 FROM members WHERE active AND 'admin'=ANY(roles) LIMIT 1");
      if (!admin.rowCount) throw new Error("At least one active administrator is required.");
      const identity = await client.query<{id:string}>(
        'INSERT INTO "user"(id,name,email,"emailVerified") VALUES ($1,$2,$3,true) ON CONFLICT(email) DO UPDATE SET name=excluded.name RETURNING id',
        [randomUUID(),name,email],
      );
      const userId = identity.rows[0].id;
      if (passwordHash) {
        const credential = await client.query<{id:string}>(
          'SELECT id FROM account WHERE "userId"=$1 AND "providerId"=$2 FOR UPDATE', [userId,"credential"],
        );
        if (credential.rowCount) {
          await client.query('UPDATE account SET password=$2,"updatedAt"=now() WHERE id=$1', [credential.rows[0].id,passwordHash]);
        } else {
          await client.query('INSERT INTO account(id,"accountId","providerId","userId",password) VALUES ($1,$2,$3,$2,$4)',
            [randomUUID(),userId,"credential",passwordHash]);
        }
        await client.query('DELETE FROM session WHERE "userId"=$1', [userId]);
        await client.query("INSERT INTO audit_events(actor,action,reason) VALUES ($1,'Set user password',$2)", [member.email,email]);
      }
      if (!active) await client.query('DELETE FROM session WHERE "userId" IN (SELECT id FROM "user" WHERE email=$1)', [email]);
      await client.query("INSERT INTO audit_events(actor,action,reason) VALUES ($1,$2,$3)", [member.email, editing ? "Updated user" : "Provisioned user", email]);
    });
  } catch (error) {
    if (error instanceof Error && !("code" in error)) return { error: error.message };
    console.error("User update failed", error);
    return { error: "Could not save the user." };
  }
  revalidatePath("/", "layout");
  return { success: "Saved." };
}

export async function setPaymentHold(id: string, _: FormState, form: FormData): Promise<FormState> {
  const member = await requireMember("finance", "finance_approver");
  if (!z.uuid().safeParse(id).success) return { error: "Invoice unavailable." };
  const reason = String(form.get("reason") || "").trim().slice(0, 500);
  if (!reason) return { error: "Enter a reason." };
  const hold = form.get("hold") === "true";
  const updated = await pool.query(
    `WITH updated AS (UPDATE entries SET payment_hold=$2, version=version+1 WHERE id=$1 AND kind='invoice' AND status='approved' RETURNING id,revision)
     INSERT INTO audit_events(entry_id,actor,action,revision,reason)
     SELECT id,$3,$4,revision,$5 FROM updated`,
    [id, hold, member.email, hold ? "Paused reminders" : "Resumed reminders", reason],
  );
  if (!updated.rowCount) return { error: "Invoice unavailable." };
  revalidatePath("/", "layout");
  return { success: "Reminder preference updated." };
}
