import Link from "next/link";
import { PageHeader, RecordsTable, type EntryRow } from "@/components/records";
import { requireMember } from "@/lib/auth";
import { pool } from "@/lib/db";
import { canRead } from "@/lib/permissions";
import { PaymentReminders } from "@/components/payment-reminders";

export default async function Work({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const [member, { view }] = await Promise.all([requireMember(), searchParams]);
  const { rows } = await pool.query<EntryRow>(
    `SELECT e.*,p.name AS party_name FROM entries e LEFT JOIN parties p ON p.id=e.party_id
      WHERE e.status='draft' AND e.creator=$1 AND (NOT $2::boolean OR EXISTS (
        SELECT 1 FROM audit_events a WHERE a.entry_id=e.id AND a.revision=e.revision AND a.action='return'
      )) ORDER BY e.updated_at DESC LIMIT 100`, [member.email, view === "returned"],
  );
  return <>
    <PageHeader title="My Work" />
    <nav className="tabs"><Link href="/work" aria-current={!view ? "page" : undefined}>My Drafts</Link>
      <Link href="/work?view=returned" aria-current={view === "returned" ? "page" : undefined}>Returned to Me</Link>
      <Link href="/work?view=reminders" aria-current={view === "reminders" ? "page" : undefined}>Payment Reminders</Link></nav>
    {view === "reminders" ? <PaymentReminders member={member} /> :
      <RecordsTable rows={rows.filter(record => canRead(member, record.kind, record.creator))} />}
  </>;
}
