import Link from "next/link";
import { PageHeader, RecordsTable, type EntryRow } from "@/components/records";
import { has, requireMember } from "@/lib/auth";
import { CashCountReviews } from "@/components/cash-count-reviews";
import { pool } from "@/lib/db";
import { isKind, kinds, type Kind } from "@/lib/domain";
import { canReview } from "@/lib/permissions";

export default async function Approvals({ searchParams }: { searchParams: Promise<{ view?: string; kind?: string }> }) {
  const [member, filters] = await Promise.all([requireMember(), searchParams]);
  const available = (Object.keys(kinds) as Kind[]).filter(kind => canReview(member, kind));
  const kind = filters.kind === "cash_count" && has(member,"finance_approver") ? "cash_count" : filters.kind && isKind(filters.kind) && available.includes(filters.kind) ? filters.kind : "";
  const history = filters.view === "history";
  const { rows } = await pool.query<EntryRow>(
    `SELECT e.*,p.name AS party_name FROM entries e LEFT JOIN parties p ON p.id=e.party_id
      WHERE e.kind=ANY($1::text[]) AND ($2='' OR e.kind=$2)
        AND CASE WHEN $3 THEN EXISTS (
          SELECT 1 FROM audit_events a WHERE a.entry_id=e.id AND a.actor=$4 AND a.action IN ('approve','return')
        ) ELSE e.status='submitted' AND e.creator<>$4 AND e.submitter<>$4 AND NOT EXISTS (
          SELECT 1 FROM entry_editors f WHERE f.entry_id=e.id AND f.revision=e.revision AND f.email=$4
        ) END
      ORDER BY e.updated_at DESC LIMIT 100`,
    [available, kind, history, member.email],
  );
  return <>
    <PageHeader title="Approvals" />
    <nav className="tabs"><Link href="/approvals" aria-current={!history ? "page" : undefined}>Pending Review</Link>
      <Link href="/approvals?view=history" aria-current={history ? "page" : undefined}>Review History</Link></nav>
    <form className="filters">
      {history && <input type="hidden" name="view" value="history" />}
      <label>Record type<select name="kind" defaultValue={kind}><option value="">All record types</option>
        {available.map(value => <option key={value} value={value}>{kinds[value].label}</option>)}
        {has(member,"finance_approver") && <option value="cash_count">Petty Cash Count</option>}
      </select></label><button className="button">Filter</button>
    </form>
    {kind !== "cash_count" && <RecordsTable rows={rows} />}
    {(!kind || kind === "cash_count") && <CashCountReviews member={member} history={history} />}
  </>;
}
