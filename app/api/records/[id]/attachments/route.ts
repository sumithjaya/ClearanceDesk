import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { currentMember } from "@/lib/auth";
import { transaction } from "@/lib/db";
import type { Entry } from "@/lib/domain";
import { audit } from "@/lib/entries";
import { canEdit } from "@/lib/permissions";
import { fileType, limitedFormData, uploadPath } from "@/lib/uploads";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404 });
  const origin = new URL(process.env.BETTER_AUTH_URL || request.url).origin;
  if (request.headers.get("origin") !== origin) return new Response(null, { status: 403 });
  const member = await currentMember();
  if (!member) return new Response(null, { status: 401 });
  const max = 4 * 1024 * 1024;
  let form: FormData;
  try {
    form = await limitedFormData(request,max + 128 * 1024);
  } catch (error) {
    return new Response(error instanceof RangeError ? "Upload one file up to 4 MiB." : "Invalid attachment form. Reload the page and try again.",
      {status:error instanceof RangeError ? 413 : 400});
  }
  let destination: string | undefined;
  let filename: string | undefined;
  let mediaType: string | undefined;
  let bytes: Buffer | undefined;
  const removeId = form.get("remove");
  if (typeof removeId === "string" && !z.uuid().safeParse(removeId).success) return new Response(null, { status: 400 });
  if (!removeId) {
    const file = form.get("file");
    if (!(file instanceof File) || file.size < 1 || file.size > max) return new Response("Upload one file up to 4 MiB.", { status: 413 });
    bytes = Buffer.from(await file.arrayBuffer());
    mediaType = fileType(bytes);
    if (!mediaType) return new Response("Choose a PDF, PNG or JPEG.", { status: 415 });
    filename = file.name.split(/[\\/]/).at(-1)?.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 180) || "attachment";
  }
  try {
    const entry = await transaction(async client => {
      const { rows: [record] } = await client.query<Entry>("SELECT * FROM entries WHERE id=$1 FOR UPDATE", [id]);
      if (!record || !canEdit(member, record)) return undefined;
      if (typeof removeId === "string") {
        const { rowCount } = await client.query(
          "UPDATE attachments SET revision_removed=$3 WHERE id=$1 AND entry_id=$2 AND revision_removed IS NULL",
          [removeId, id, record.revision],
        );
        if (!rowCount) return undefined;
        await audit(client, record, member.email, "Removed attachment", removeId);
      } else if (bytes && mediaType && filename) {
        const attachmentId = randomUUID();
        const stored = uploadPath(attachmentId);
        await mkdir(path.dirname(stored), { recursive: true });
        await writeFile(stored, bytes, { flag: "wx" });
        destination = stored;
        await client.query(
          "INSERT INTO attachments (id,entry_id,revision_added,filename,media_type,byte_count,added_by) VALUES ($1,$2,$3,$4,$5,$6,$7)",
          [attachmentId, id, record.revision, filename, mediaType, bytes.length, member.email],
        );
        await audit(client, record, member.email, "Added attachment", filename);
      }
      await client.query("UPDATE entries SET version=version+1,updated_at=now() WHERE id=$1", [id]);
      await client.query("INSERT INTO entry_editors VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [id, record.revision, member.email]);
      return record;
    });
    if (!entry) return new Response(null, { status: 404 });
    return NextResponse.redirect(new URL(`/records/${entry.kind}/${id}?tab=attachments`, origin), 303);
  } catch (error) {
    if (destination) await unlink(destination).catch(() => undefined);
    console.error("Attachment could not be stored", error);
    return new Response("Attachment could not be saved.", { status: 500 });
  }
}
