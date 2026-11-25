import { readFile } from "node:fs/promises";
import { z } from "zod";
import { currentMember } from "@/lib/auth";
import { pool } from "@/lib/db";
import type { Kind } from "@/lib/domain";
import { canRead } from "@/lib/permissions";
import { uploadPath } from "@/lib/uploads";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const member = await currentMember();
  const { id } = await params;
  if (!member || !z.uuid().safeParse(id).success) return new Response(null, { status: 404 });
  const { rows: [file] } = await pool.query<{ kind: Kind; creator: string; filename: string; media_type: string }>(
    `SELECT e.kind,e.creator,a.filename,a.media_type
       FROM attachments a JOIN entries e ON a.entry_id=e.id WHERE a.id=$1`, [id],
  );
  if (!file || !canRead(member, file.kind, file.creator)) return new Response(null, { status: 404 });
  const bytes = await readFile(uploadPath(id)).catch(() => undefined);
  if (!bytes) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(bytes), { headers: {
    "Content-Type": file.media_type,
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.filename).replace(/['()*]/g, char => "%" + char.charCodeAt(0).toString(16))}`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}
