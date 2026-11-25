"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { updateDocumentSettings } from "@/lib/document-settings";
import type { FormState } from "./actions";

export async function saveDocumentSettings(kind: string, _: FormState, form: FormData): Promise<FormState> {
  const member = await requireMember("admin");
  try { await updateDocumentSettings(member, kind, form); }
  catch (error) {
    return {error: error instanceof z.ZodError ? "Check the prefix, separator, digits and next number." : error instanceof Error && !("code" in error) ? error.message : "Settings could not be saved."};
  }
  revalidatePath("/", "layout");
  return {success:"Settings saved. Existing document numbers stay unchanged."};
}
