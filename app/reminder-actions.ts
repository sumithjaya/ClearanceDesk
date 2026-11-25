"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { pool } from "@/lib/db";
import { reminderPreview } from "@/lib/reminders";
import type { FormState } from "./actions";

export async function updateReminderRules(_: FormState, form: FormData): Promise<FormState> {
  const member = await requireMember("finance", "finance_approver");
  const rule = z.object({ days_before: z.coerce.number().int().min(0).max(90), repeat_days: z.coerce.number().int().min(1).max(90) })
    .safeParse(Object.fromEntries(form));
  if (!rule.success) return { error: "Check the reminder intervals." };
  const enabled = form.get("enabled") === "on";
  if (enabled && (!process.env.EMAIL_FROM || !process.env.RESEND_API_KEY || !process.env.PAYMENT_INSTRUCTIONS)) {
    return { error: "Configure the sender, email service, and payment instructions before enabling reminders." };
  }
  await pool.query(
    `WITH changed AS (UPDATE reminder_rules SET days_before=$1,repeat_days=$2,enabled=$3 WHERE id RETURNING enabled)
     INSERT INTO audit_events(actor,action,reason) SELECT $4,'Updated reminder rules',enabled::text FROM changed`,
    [rule.data.days_before, rule.data.repeat_days, enabled, member.email],
  );
  revalidatePath("/accounts/reminders");
  return { success: "Reminder rules saved." };
}

export async function queueManualReminder(id: string, _: FormState, form: FormData): Promise<FormState> {
  const member = await requireMember("finance", "finance_approver");
  if (!z.uuid().safeParse(id).success) return { error: "Invoice unavailable." };
  const nonce = z.uuid().safeParse(form.get("nonce"));
  if (!nonce.success) return { error: "Reload the preview before continuing." };
  if (!process.env.EMAIL_FROM || !process.env.RESEND_API_KEY || !process.env.PAYMENT_INSTRUCTIONS) {
    return { error: "Configure the sender, email service, and payment instructions first." };
  }
  const preview = await reminderPreview(id);
  if (!preview?.data.email || preview.data.paused || preview.data.payment_hold) return { error: "The invoice is paid, paused, or missing a billing contact." };
  const { data, subject, body } = preview;
  const result = await pool.query(
    `WITH queued AS (
      INSERT INTO reminder_delivery(entry_id,milestone,recipient,subject,body,requested_by)
      VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (entry_id,milestone) DO NOTHING RETURNING entry_id
    ) INSERT INTO audit_events(entry_id,actor,action)
      SELECT entry_id,$6,'Queued manual reminder' FROM queued`,
    [id, `manual:${nonce.data || randomUUID()}`, data.email, subject, body, member.email],
  );
  revalidatePath("/", "layout");
  return { success: result.rowCount ? "Reminder queued." : "This reminder is already queued." };
}
