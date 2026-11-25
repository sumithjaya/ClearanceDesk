import { WorkspaceIcon } from "@/components/workspace-icon";
import Link from "next/link";
import { PageHeader, RecordsTable, type EntryRow } from "@/components/records";
import { has, requireMember } from "@/lib/auth";
import { pool } from "@/lib/db";
import { businessToday, formatMoney } from "@/lib/domain";
import { PaymentReminders } from "@/components/payment-reminders";

export default async function Dashboard() {
  const member = await requireMember();
  const finance = has(member, "finance", "finance_approver");
  const [jobs, recent, work, overdue] = await Promise.all([
    pool.query<{ progress: string; total: string }>("SELECT progress,count(*) AS total FROM entries WHERE kind='job' AND status='approved' GROUP BY progress"),
    pool.query<EntryRow>("SELECT e.*, p.name AS party_name FROM entries e LEFT JOIN parties p ON p.id=e.party_id WHERE e.kind='job' ORDER BY e.updated_at DESC LIMIT 8"),
    pool.query<{ drafts: string; review: string }>(`SELECT count(*) FILTER (WHERE creator=$1 AND status='draft') AS drafts,
      count(*) FILTER (WHERE status='submitted' AND creator<>$1 AND submitter<>$1 AND kind = ANY($2::text[])
        AND NOT EXISTS (SELECT 1 FROM entry_editors f WHERE f.entry_id=entries.id AND f.revision=entries.revision AND f.email=$1))
      + (SELECT count(*) FROM cash_counts WHERE status='submitted' AND creator<>$1 AND $3) AS review FROM entries`, [
      member.email, [
        ...(has(member, "approver") ? ["job", "transport"] : []),
        ...(has(member, "finance_approver") ? ["receipt","voucher","invoice","bill","journal","settlement","petty_cash"] : []),
        ...(has(member, "hr_approver") ? ["leave"] : []), ...(has(member, "payroll_approver") ? ["payroll"] : []),
      ],
      has(member,"finance_approver"),
    ]),
    finance ? pool.query<{ total: string }>("SELECT coalesce(sum(o.balance),0)::text AS total FROM open_entries o JOIN entries e ON e.id=o.id WHERE e.kind='invoice' AND e.due_on<$1", [businessToday()]) : null,
  ]);
  const counts = Object.fromEntries(jobs.rows.map(row => [row.progress, Number(row.total)]));
  const active = (counts.opened ?? 0) + (counts.filed ?? 0) + (counts.cleared ?? 0);
  return <>
    <PageHeader eyebrow="Workspace" title="Operations overview" description={`Welcome back, ${member.name.split(" ")[0]}. Here’s your clearance workspace today.`}
      action={<Link className="button primary" href="/records/job/new"><WorkspaceIcon name="plus"/> New Job</Link>} />
    <section className="dashboard-banner"><div><span className="banner-kicker">YOUR OPERATIONS, CONNECTED</span><h2>Every shipment.<br/>One clear view.</h2><p>Manage your jobs, documents and approvals<br/>from one connected workspace.</p><Link href="/records/job">Open job register <WorkspaceIcon name="arrow"/></Link></div><div className="banner-art" aria-hidden="true"/><span className="banner-date">{new Date(businessToday()+"T12:00:00Z").toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric",timeZone:"Asia/Colombo"})}</span></section>
    <div className="metrics dashboard-metrics">
      <Link className="metric" href="/records/job?status=approved&progress=active"><span className="metric-heading">Active jobs <i><WorkspaceIcon name="job"/></i></span><strong>{active}</strong><small>Approved jobs in progress <WorkspaceIcon name="arrow"/></small></Link>
      <Link className="metric" href="/work"><span className="metric-heading">My drafts <i><WorkspaceIcon name="document"/></i></span><strong>{work.rows[0].drafts}</strong><small>Continue where you left off <WorkspaceIcon name="arrow"/></small></Link>
      <Link className="metric" href="/approvals"><span className="metric-heading">Pending reviews <i><WorkspaceIcon name="check"/></i></span><strong>{work.rows[0].review}</strong><small>Awaiting your review <WorkspaceIcon name="arrow"/></small></Link>
      {overdue && <Link className="metric" href="/accounts/receivables"><span className="metric-heading">Overdue receivables <i><WorkspaceIcon name="wallet"/></i></span><strong>{formatMoney(overdue.rows[0].total)}</strong><small>View outstanding invoices <WorkspaceIcon name="arrow"/></small></Link>}
    </div>
    <section className="section"><div className="section-head"><div><span className="section-kicker">SHIPMENT PIPELINE</span><h2>Clearance progress</h2></div><span className="hint">Approved jobs</span></div>
      <div className="progress-summary">{["opened","filed","cleared","closed"].map(stage => (
        <Link key={stage} href={`/records/job?progress=${stage}`}><span>{stage}</span><strong>{counts[stage] ?? 0}</strong></Link>
      ))}</div>
    </section>
    <PaymentReminders member={member} />
    <section className="section"><div className="section-head"><div><span className="section-kicker">LATEST ACTIVITY</span><h2>Recent jobs</h2></div><Link href="/records/job">View job register</Link></div>
      <RecordsTable rows={recent.rows} />
    </section>
  </>;
}
