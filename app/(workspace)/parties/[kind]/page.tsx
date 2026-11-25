import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { PageHeader } from "@/components/records";
import { saveParty } from "@/app/directory-actions";
import { has, requireMember } from "@/lib/auth";
import { pool } from "@/lib/db";
import { amountInput, businessToday, currency, formatMoney } from "@/lib/domain";

type Party = {
  id: string; name: string; email: string | null; phone: string; address: string;
  credit_limit: string; terms_days: number; reminders_paused: boolean; outstanding: string; overdue: string;
};

export default async function Directory({ params, searchParams }: {
  params: Promise<{ kind: string }>; searchParams: Promise<{ edit?: string; q?: string }>;
}) {
  const [{ kind }, filters, member] = await Promise.all([params, searchParams, requireMember()]);
  if (kind !== "client" && kind !== "supplier") notFound();
  const canManage = has(member, "finance", "finance_approver", "admin");
  const finance = has(member, "finance", "finance_approver");
  const name = kind === "client" ? "Client" : "Supplier";
  const q = (filters.q ?? "").trim().slice(0, 120);
  const { rows } = await pool.query<Party>(
    `SELECT p.*, coalesce(sum(o.balance),0)::text AS outstanding,
      coalesce(sum(o.balance) FILTER (WHERE e.due_on<$3),0)::text AS overdue
       FROM parties p LEFT JOIN entries e ON e.party_id=p.id AND ($4 OR false)
       LEFT JOIN open_entries o ON o.id=e.id
      WHERE p.kind=$1 AND p.active AND concat_ws(' ', p.name,p.email) ILIKE '%' || $2 || '%'
      GROUP BY p.id ORDER BY p.name LIMIT 200`, [kind, q, businessToday(), finance],
  );
  const selected = rows.find(row => row.id === filters.edit);
  const showForm = canManage && (selected || filters.edit === "new");
  return <>
    <PageHeader title={`${name} Register`}
      action={canManage && <Link className="button primary" href={`/parties/${kind}?edit=new`}>New {name}</Link>} />
    {showForm && <section className="panel"><h2>{selected ? `Edit ${name.toLowerCase()}` : `New ${name.toLowerCase()}`}</h2>
      <ActionForm action={saveParty.bind(null, kind, selected?.id)}>
        <div className="grid-two">
          <label>Name<input name="name" defaultValue={selected?.name} required /></label>
          <label>Billing email<input name="email" type="email" defaultValue={selected?.email ?? ""} /></label>
          <label>Phone<input name="phone" defaultValue={selected?.phone} /></label>
          <label>Payment terms (days)<input name="terms" type="number" min={0} max={365} defaultValue={selected?.terms_days ?? 0} required /></label>
          {kind === "client" && <>
            <label>Credit limit ({currency()})<input name="credit" inputMode="decimal" defaultValue={amountInput(selected?.credit_limit ?? "0")} /></label>
            <label className="inline"><input name="pause" type="checkbox" defaultChecked={selected?.reminders_paused} /> Pause reminder emails</label>
          </>}
        </div>
        <label>Billing address<textarea name="address" defaultValue={selected?.address} rows={2} /></label>
        <div className="actions"><button className="button primary">Save {name}</button><Link className="button" href={`/parties/${kind}`}>Close</Link></div>
      </ActionForm>
    </section>}
    <form className="filters"><label>Search<input name="q" placeholder="Name or email" defaultValue={q} /></label><button className="button">Filter</button></form>
    <div className="table-wrap"><table>
      <thead><tr><th>Name</th><th>Billing contact</th><th>Payment terms</th>
        {finance && kind === "client" && <th className="money">Credit limit</th>}
        {finance && <><th className="money">Outstanding</th><th className="money">Overdue</th></>}
        {finance && kind === "client" && <th className="money">Available credit</th>}
        {canManage && <th>Action</th>}
      </tr></thead>
      <tbody>{rows.length ? rows.map(row => <tr key={row.id}>
        <td>{finance ? <Link href={`/accounts/${kind === "client" ? "receivables" : "payables"}?party=${row.id}`}>{row.name}</Link> : row.name}</td>
        <td>{row.email || "—"}{row.phone && <small>{row.phone}</small>}</td><td>{row.terms_days} days</td>
        {finance && kind === "client" && <td className="money">{formatMoney(row.credit_limit)}</td>}
        {finance && <><td className="money">{formatMoney(row.outstanding)}</td><td className="money">{formatMoney(row.overdue)}</td></>}
        {finance && kind === "client" && <td className="money">{formatMoney(BigInt(row.credit_limit) - BigInt(row.outstanding))}</td>}
        {canManage && <td><Link href={`/parties/${kind}?edit=${row.id}`}>Edit</Link></td>}
      </tr>) : <tr><td colSpan={8} className="empty">No {kind}s found.</td></tr>}</tbody>
    </table></div>
  </>;
}
