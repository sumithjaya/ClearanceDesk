import { z } from "zod";
import type { Member } from "./auth";
import { transaction } from "./db";
import { isKind } from "./domain";

export async function updateDocumentSettings(member: Member, kind: string, form: FormData) {
  if (!member.roles.includes("admin")) throw new Error("Administrator access is required.");
  if (!isKind(kind)) throw new Error("Invalid document type.");
  const data = z.object({
    prefix: z.string().trim().regex(/^[A-Za-z0-9]{1,20}$/),
    separator: z.enum(["-", "/", ""]),
    digits: z.coerce.number().int().min(1).max(12),
    next_number: z.string().regex(/^[1-9]\d{0,15}$/).refine(v => BigInt(v) <= 9000000000000000n),
    version: z.coerce.number().int().positive(),
  }).parse(Object.fromEntries(form));
  await transaction(async client => {
    const { rows: [before] } = await client.query("SELECT * FROM document_number_settings WHERE kind=$1 FOR UPDATE", [kind]);
    if (!before || before.version !== data.version) throw new Error("Settings or the next number changed. Reload and try again.");
    if (BigInt(data.next_number) < BigInt(before.next_number)) throw new Error("The next number cannot move backwards.");
    const year = form.get("include_year") === "on", approval = form.get("approval_required") === "on";
    await client.query("UPDATE document_number_settings SET prefix=$2,separator=$3,digits=$4,next_number=$5,include_year=$6,approval_required=$7,version=version+1 WHERE kind=$1", [kind,data.prefix,data.separator,data.digits,data.next_number,year,approval]);
    await client.query("INSERT INTO audit_events(actor,action,reason) VALUES ($1,$2,$3)", [member.email,"Updated document settings",JSON.stringify({kind,before,after:{...data,include_year:year,approval_required:approval}})]);
  });
}
