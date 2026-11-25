"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { transaction } from "@/lib/db";
import { syncJobInvoice } from "@/lib/job-invoice";
import { getEntry } from "@/lib/entries";
import { canCreate } from "@/lib/permissions";
import { isKind } from "@/lib/domain";
import { advanceJob, saveEntry, transitionEntry } from "@/lib/entries";

export type FormState = { error?: string; success?: string };

function message(error: unknown) {
  if (error instanceof z.ZodError) return error.issues[0]?.message || "Check the entered values.";
  if (error instanceof Error && !("code" in error)) return error.message;
  console.error("Record update failed", error);
  return "The record could not be saved. Please try again.";
}

export async function saveRecord(kind: string, id: string | undefined, _: FormState, form: FormData): Promise<FormState> {
  const member = await requireMember();
  if (!isKind(kind)) return { error: "Invalid record type." };
  let recordId: string;
  try {
    recordId = await saveEntry(kind, member, form, id);
  } catch (error) {
    return { error: message(error) };
  }
  revalidatePath("/", "layout");
  redirect(`/records/${kind}/${recordId}`);
}

export async function changeRecord(id: string, _: FormState, form: FormData): Promise<FormState> {
  const member = await requireMember();
  try {
    const version = z.coerce.number().int().positive().parse(form.get("version"));
    const action = z.enum(["submit", "approve", "return", "reopen", "progress"]).parse(form.get("action"));
    const reason = z.string().trim().max(1000).parse(form.get("reason") ?? "");
    if (action === "progress") await advanceJob(member, id, version);
    else await transitionEntry(member, id, version, action, reason);
  } catch (error) {
    return { error: message(error) };
  }
  revalidatePath("/", "layout");
  return { success: "Record updated." };
}

export async function generateJobInvoice(id: string, _: FormState, _form: FormData): Promise<FormState> {
  const member = await requireMember();
  try {
    const job = await getEntry(id, member);
    if (!job || job.kind !== "job" || !canCreate(member, "invoice")) throw new Error("You cannot generate this invoice.");
    if (!job.party_id) throw new Error("Select a client for the job first.");
    await transaction(client => syncJobInvoice(client, id, member.email));
  } catch (error) { return {error: message(error)}; }
  revalidatePath("/", "layout");
  return {success: "Client invoice updated. Open Invoices & Bills to review it."};
}
