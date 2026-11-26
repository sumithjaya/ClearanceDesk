import Link from "next/link";
import { saveCashCount, reviewCashCount } from "@/app/cash-actions";
import { has, type Member } from "@/lib/auth";
import { pool } from "@/lib/db";
import { amountInput, businessToday, formatMoney } from "@/lib/domain";
import { ActionForm } from "./action-form";
import { Badge, PageHeader, RecordsTable, type EntryRow } from "./records";

export async function PettyCash({ member }: {member:Member}) {
  const [balance,counts,replenishments] = await Promise.all([
    pool.query<{balance:string}>("SELECT coalesce(sum(l.debit-l.credit),0)::text AS balance FROM accounts a LEFT JOIN posting_lines l ON l.account_id=a.id WHERE a.code='1020'"),
    pool.query<{id:string;counted_on:string;counted:string;expected:string;creator:string;status:string;notes:string;return_reason:string|null}>(`SELECT c.*,
      (SELECT reason FROM audit_events a WHERE a.cash_count_id=c.id AND a.action='Cash count return' ORDER BY a.created_at DESC,a.id DESC LIMIT 1) AS return_reason
      FROM cash_counts c ORDER BY c.created_at DESC LIMIT 100`),
    pool.query<EntryRow>("SELECT * FROM entries WHERE kind='voucher' AND subtype='Petty Cash Replenishment' ORDER BY serial DESC LIMIT 50"),
  ]);
  return <>
    <PageHeader title="Petty Cash" action={<Link className="button primary" href="/records/petty_cash/new">New Petty Cash Voucher</Link>} />
    <div className="metrics"><div className="metric"><span>Petty cash fund · Posted balance</span><strong>{formatMoney(balance.rows[0].balance)}</strong></div></div>
    <div className="actions"><Link className="button" href="/records/petty_cash">Voucher Register</Link>
      <Link className="button" href="/records/voucher/new?subtype=Petty%20Cash%20Replenishment">Create Replenishment</Link>
      <Link className="button" href="/accounts/ledger">General Ledger</Link></div>
    <section className="panel pagination"><h2>Record cash count</h2>
      <ActionForm action={saveCashCount}>
        <div className="grid-two"><label>Count date<input name="date" type="date" defaultValue={businessToday()} required /></label>
          <label>Cash counted<input name="amount" inputMode="decimal" required /></label></div>
        <label>Notes<textarea name="notes" rows={2} /></label>
        <p className="hint">The expected balance is captured from posted transactions through the count date when saved. Differences can be reviewed and adjusted through an approved journal.</p>
        <div><button className="button primary">Save Draft</button></div>
      </ActionForm>
    </section>
    <section className="section"><div className="section-head"><h2>Cash counts</h2></div>
      <div className="table-wrap"><table><thead><tr><th>Date</th><th>Counted</th><th>Expected</th><th>Difference</th><th>Status</th><th>Review</th></tr></thead>
        <tbody>{counts.rows.map(count => <tr key={count.id}>
          <td>{count.counted_on}<small>{count.notes}</small>{count.return_reason && <small>Last return reason: {count.return_reason}</small>}</td><td>{formatMoney(count.counted)}</td><td>{formatMoney(count.expected)}</td>
          <td>{formatMoney(BigInt(count.counted)-BigInt(count.expected))}</td><td><Badge value={count.status} /></td>
          <td>{count.status === "draft" && count.creator === member.email && <ActionForm action={reviewCashCount.bind(null,count.id)}>
            <button className="button" name="action" value="submit">Submit</button>
          </ActionForm>}
          {count.status === "draft" && count.creator === member.email && <details><summary>Edit count</summary>
            <ActionForm action={saveCashCount}>
              <input type="hidden" name="id" value={count.id} />
              <label>Date<input name="date" type="date" defaultValue={count.counted_on} required /></label>
              <label>Cash counted<input name="amount" defaultValue={amountInput(count.counted)} required /></label>
              <label>Notes<textarea name="notes" defaultValue={count.notes} /></label>
              <button className="button">Save Draft</button>
            </ActionForm>
          </details>}
          {count.status === "submitted" && count.creator !== member.email && has(member,"finance_approver") && <ActionForm action={reviewCashCount.bind(null,count.id)}>
            <label>Return reason<input name="reason" /></label>
            <div className="actions"><button className="button primary" name="action" value="approve">Approve</button>
              <button className="button" name="action" value="return">Return</button></div>
          </ActionForm>}</td>
        </tr>)}</tbody>
      </table></div>
    </section>
    <section className="section"><div className="section-head"><h2>Replenishments</h2></div><RecordsTable rows={replenishments.rows} /></section>
  </>;
}
