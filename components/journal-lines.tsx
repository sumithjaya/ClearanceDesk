import { pool } from "@/lib/db";
import { formatMoney, type Entry } from "@/lib/domain";

export async function JournalLines({ entry }: { entry: Entry }) {
  const lines = entry.details.lines ?? [];
  const { rows } = await pool.query<{ id: string; code: string; name: string }>(
    "SELECT id,code,name FROM accounts WHERE id=ANY($1::uuid[])",
    [lines.map(line => line.account)],
  );
  const accounts = new Map(rows.map(account => [account.id, account]));
  const debit = lines.reduce((total, line) => total + BigInt(line.debit), 0n);
  const credit = lines.reduce((total, line) => total + BigInt(line.credit), 0n);
  return <section className="section">
    <div className="section-head"><h2>Journal lines</h2></div>
    <div className="table-wrap"><table>
      <thead><tr><th>Account</th><th className="money">Debit</th><th className="money">Credit</th></tr></thead>
      <tbody>{lines.map((line, index) => {
        const account = accounts.get(line.account);
        return <tr key={index}>
          <td>{account ? account.code + " · " + account.name : "Account unavailable"}</td>
          <td className="money">{formatMoney(line.debit)}</td>
          <td className="money">{formatMoney(line.credit)}</td>
        </tr>;
      })}
      {!lines.length && <tr><td colSpan={3} className="empty">No journal lines entered.</td></tr>}
      </tbody>
      <tfoot><tr><th>Total</th><th className="money">{formatMoney(debit)}</th><th className="money">{formatMoney(credit)}</th></tr></tfoot>
    </table></div>
    {debit !== credit && <p className="form-error">The journal is out of balance by {formatMoney(debit - credit)}.</p>}
  </section>;
}
