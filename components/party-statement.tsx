import Link from "next/link";
import { pool } from "@/lib/db";
import { partyStatement } from "@/lib/party-statement";
import { documentNumber, formatMoney } from "@/lib/domain";

export async function PartyStatement({party,payable,from,to}:{party:string;payable:boolean;from:string;to:string}) {
  if (!party) return <p className="panel">Select a {payable ? "supplier" : "client"} to view their statement.</p>;
  if (from > to) return <p role="alert" className="panel">The start date must be on or before the end date.</p>;
  const statement=await partyStatement(pool,party,payable,from,to);
  return <section className="panel"><h2>Statement of account</h2>
    <p>{from} to {to} · Opening balance {formatMoney(statement.opening)} · Closing balance {formatMoney(statement.closing)}</p>
    <p className="hint">Positive balances are {payable ? "payable to the supplier" : "receivable from the client"}. Negative balances represent net advances or credits. Includes posted payments, advances and reversals.</p>
    <div className="table-wrap"><table><thead><tr><th>Date</th><th>Reference</th><th>Description</th><th className="money">Debit</th><th className="money">Credit</th><th className="money">Balance</th></tr></thead>
      <tbody><tr><td>{from}</td><td colSpan={4}>Opening balance</td><td className="money">{formatMoney(statement.opening)}</td></tr>
        {statement.movements.map(row=><tr key={row.posting_id}><td>{row.posted_on}</td>
          <td><Link href={`/records/${row.kind}/${row.id}`}>{documentNumber(row)}</Link></td>
          <td>{row.reversal_of ? "Reversal · " : ""}{row.title}</td><td className="money">{formatMoney(row.debit)}</td><td className="money">{formatMoney(row.credit)}</td><td className="money">{formatMoney(row.balance)}</td>
        </tr>)}
        {!statement.movements.length && <tr><td colSpan={6}>No posted movements in this period.</td></tr>}
      </tbody><tfoot><tr><th colSpan={3}>Period totals / closing balance</th><th className="money">{formatMoney(statement.debit)}</th><th className="money">{formatMoney(statement.credit)}</th><th className="money">{formatMoney(statement.closing)}</th></tr></tfoot>
    </table></div>
  </section>;
}
