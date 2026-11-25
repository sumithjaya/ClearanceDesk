import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, RecordsTable, type EntryRow } from "@/components/records";
import { requireMember } from "@/lib/auth";
import { pool } from "@/lib/db";
import { isKind, jobProgress, kinds } from "@/lib/domain";
import { canCreate, canRead } from "@/lib/permissions";

export default async function Register({ params, searchParams }: {
  params: Promise<{ kind: string }>;
  searchParams: Promise<{ q?: string; progress?: string; status?: string; page?: string }>;
}) {
  const [{ kind }, filters, member] = await Promise.all([params, searchParams, requireMember()]);
  if (!isKind(kind) || !canRead(member, kind)) notFound();
  const q = (filters.q || "").trim().slice(0, 120);
  const page = Math.min(100000, Math.max(1, Number.parseInt(filters.page || "", 10) || 1));
  const status = ["draft", "submitted", "approved"].includes(filters.status ?? "") ? filters.status : "";
  const progress = kind === "job" && filters.progress === "active" ? "active" : jobProgress.find(stage => stage === filters.progress) ?? "";
  const records = await pool.query<EntryRow>(
    `SELECT e.*,p.name AS party_name,emp.full_name AS employee_name,o.balance::text
       FROM entries e LEFT JOIN parties p ON p.id=e.party_id LEFT JOIN employees emp ON emp.id=e.employee_id LEFT JOIN open_entries o ON o.id=e.id
      WHERE e.kind=$1 AND ($1<>'leave' OR e.creator=$2)
        AND ($3='' OR concat_ws(' ',e.title,p.name,e.document_number,e.serial,e.details->>'shipment',e.details->>'customs') ILIKE '%' || $3 || '%')
        AND ($4='' OR e.status=$4) AND ($5='' OR e.progress=$5 OR ($5='active' AND e.kind='job' AND e.status='approved' AND e.progress<>'closed'))
      ORDER BY e.serial DESC LIMIT $6 OFFSET $7`,
    [kind, member.email, q, status, progress, 51, (page - 1) * 50],
  );
  const link = (to: number) => `/records/${kind}?${new URLSearchParams({ q, status: status || "", progress, page: String(to) })}`;
  return <>
    <PageHeader title={kind === "job" ? "Clearance Jobs" : kind === "leave" ? "My Leave" : kinds[kind].plural}
      description={kind === "job" ? "All customer jobs, job operations and settlements. Open a job to manage its declaration, expenses, advances and supporting documents." : undefined}
      action={canCreate(member, kind) && <Link className="button primary" href={`/records/${kind}/new`}>New {kinds[kind].label}</Link>} />
    <form className="filters">
      <label>Search<input name="q" defaultValue={q} placeholder="Reference, title or client" /></label>
      <label>Approval<select name="status" defaultValue={status}><option value="">All statuses</option>
        <option value="draft">Draft</option><option value="submitted">Submitted</option><option value="approved">Approved</option>
      </select></label>
      {kind === "job" && <label>Clearance progress<select name="progress" defaultValue={progress}><option value="">All stages</option>
        <option value="active">Active approved jobs</option>
        {jobProgress.map(value => <option key={value}>{value}</option>)}
      </select></label>}
      <button className="button">Filter</button>
    </form>
    <RecordsTable rows={records.rows.slice(0, 50)} />
    {(page > 1 || records.rows.length > 50) && <div className="actions pagination">
      {page > 1 && <Link className="button" href={link(page - 1)}>Previous</Link>}
      {records.rows.length > 50 && <Link className="button" href={link(page + 1)}>Next</Link>}
    </div>}
  </>;
}
