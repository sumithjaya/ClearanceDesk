import Link from "next/link";
import { z } from "zod";
import { importBank, reconcileBank } from "@/app/bank-actions";
import { pool } from "@/lib/db";
import { formatMoney } from "@/lib/domain";
import { bankSummary } from "@/lib/bank";
import { ActionForm } from "./action-form";
import { PageHeader } from "./records";

export async function Bank({ selected }: { selected?: string }) {
  const accounts = await pool.query<{id:string;code:string;name:string}>("SELECT id,code,name FROM accounts WHERE class='asset' AND active ORDER BY code");
  const statements = await pool.query<{id:string;reference:string;name:string;account_id:string;opening:string;closing:string;ending_on:string;finalized_at:Date|null}>(
    "SELECT s.*,a.name FROM bank_statements s JOIN accounts a ON a.id=s.account_id ORDER BY s.created_at DESC",
  );
  const statement = z.uuid().safeParse(selected).success ? statements.rows.find(row => row.id === selected) : undefined;
  const summary = statement ? await bankSummary(pool,statement.id) : null;
  const lines = statement ? await pool.query<{id:string;transaction_ref:string;booked_on:string;description:string;amount:string;posting_id:string|null;line_no:number|null}>(
    "SELECT * FROM bank_statement_lines WHERE statement_id=$1 ORDER BY booked_on,transaction_ref", [statement.id],
  ) : null;
  const ledger = statement ? await pool.query<{posting_id:string;line_no:number;posted_on:string;amount:string;title:string}>(
    `SELECT l.posting_id,l.line_no,p.posted_on,(l.debit-l.credit)::text AS amount,
       CASE WHEN e.kind='payroll' THEN 'Payroll summary' ELSE e.title END AS title
       FROM posting_lines l JOIN postings p ON p.id=l.posting_id JOIN entries e ON e.id=p.entry_id
       LEFT JOIN bank_statement_lines b ON b.posting_id=l.posting_id AND b.line_no=l.line_no
       WHERE l.account_id=$1 AND p.posted_on <= $3 AND (b.id IS NULL OR b.statement_id=$2) ORDER BY p.posted_on`, [statement.account_id,statement.id,statement.ending_on],
  ) : null;
  return <>
    <PageHeader title="Bank Reconciliation" />
    {!statement && <section className="panel"><h2>Import bank statement</h2><ActionForm action={importBank}>
      <div className="grid-two">
        <label>Bank account<select name="account" required><option value="">Select…</option>{accounts.rows.map(a => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label>
        <label>Statement reference<input name="reference" required /></label>
        <label>Statement ending date<input name="ending_on" type="date" required /></label>
        <label>Opening balance<input name="opening" inputMode="decimal" required /></label>
        <label>Closing balance<input name="closing" inputMode="decimal" required /></label>
      </div>
      <label>CSV statement<input type="file" name="file" accept=".csv" required /></label>
      <p className="hint">Columns must be reference,date,description,amount. Use positive amounts for money in and negative amounts for money out.</p>
      <div><button className="button primary">Import Statement</button></div>
    </ActionForm></section>}
    {statement && <>
      <section className="panel"><h2>{statement.reference} · {statement.name}</h2>
        <p>Ending {statement.ending_on} · Opening {formatMoney(statement.opening)} · Closing {formatMoney(statement.closing)}</p>
        <p>{statement.finalized_at ? "Finalized" : "In progress"}</p>
      </section>
      {summary && <section className="panel"><h2>Balance reconciliation</h2>
        <p>Ledger balance: {formatMoney(summary.ledger)}</p>
        <p>Less outstanding net transactions: {formatMoney(summary.uncleared)}</p>
        <p>Adjusted ledger balance: {formatMoney(summary.adjusted)}</p>
        <p><strong>Difference from bank statement: {formatMoney(summary.difference)}</strong></p>
        <p className="hint">Balances use ledger entries through the statement ending date. Transactions cleared on later statements, or on other unfinished statements, remain outstanding here. Record bank fees, interest, and opening balances in approved journals before matching.</p>
        {statement.finalized_at && <p className="hint">These balances reflect the current ledger, including any corrections posted after finalization.</p>}
        {summary.outstanding.length > 0 && <details><summary>Outstanding ledger transactions ({summary.outstanding.length})</summary>
          <div className="table-wrap"><table><thead><tr><th>Date</th><th>Ledger reference</th><th>Amount</th></tr></thead><tbody>
            {summary.outstanding.map(row => <tr key={row.posting_id+"/"+row.line_no}><td>{row.posted_on}</td><td>{row.title}</td><td>{formatMoney(row.amount)}</td></tr>)}
          </tbody></table></div>
        </details>}
      </section>}
      {lines?.rows.map(line => <section className="panel" key={line.id}>
        <h2>{line.booked_on} · {line.transaction_ref} · {formatMoney(line.amount)}</h2><p>{line.description}</p>
        {statement.finalized_at ? <p>Matched to ledger</p> : <ActionForm action={reconcileBank.bind(null,statement.id)}>
          <input type="hidden" name="line" value={line.id} />
          <label>Ledger transaction<select name="posting" defaultValue={line.posting_id ? line.posting_id + "/" + line.line_no : ""}>
            <option value="">Unmatched</option>{ledger?.rows.filter(row => row.amount === line.amount).map(row =>
              <option key={row.posting_id + "/" + row.line_no} value={row.posting_id + "/" + row.line_no}>{row.posted_on} · {row.title} · {formatMoney(row.amount)}</option>)}
          </select></label><div><button className="button" name="action" value="match">Save Match</button></div>
        </ActionForm>}
      </section>)}
      {!statement.finalized_at && <section className="panel"><ActionForm action={reconcileBank.bind(null,statement.id)}>
        <div><button name="action" value="finalize" className="button primary">Finalize Reconciliation</button></div>
      </ActionForm></section>}
    </>}
    <section className="section"><div className="section-head"><h2>Statement history</h2><Link href="/accounts/bank">Import Statement</Link></div>
      <div className="table-wrap"><table><thead><tr><th>Reference</th><th>Account</th><th>Closing balance</th><th>Status</th></tr></thead>
        <tbody>{statements.rows.map(s => <tr key={s.id}><td><Link href={`/accounts/bank?statement=${s.id}`}>{s.reference}</Link></td><td>{s.name}</td><td>{formatMoney(s.closing)}</td><td>{s.finalized_at ? "Finalized" : "In progress"}</td></tr>)}</tbody>
      </table></div>
    </section>
  </>;
}
