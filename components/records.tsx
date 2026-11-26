import Link from "next/link";
import { currency, invoicePaymentStatus, documentNumber, formatMoney, kinds, type Entry } from "@/lib/domain";

export function PageHeader({ title, description, action, eyebrow }: {
  title: string; description?: string; action?: React.ReactNode; eyebrow?: string;
}) {
  return <header className="page-head"><div>
    {eyebrow && <div className="eyebrow">{eyebrow}</div>}
    <h1>{title}</h1>{description && <p>{description}</p>}
  </div>{action && <div className="actions">{action}</div>}</header>;
}

export function Badge({ value }: { value: string }) {
  return <span className={`badge badge-${value.toLowerCase().replaceAll(" ", "-")}`}>{value}</span>;
}

export type EntryRow = Entry & { party_name?: string; balance?: string; job_number?: string; employee_name?: string };

export function RecordsTable({ rows, showBalance = false }: { rows: EntryRow[]; showBalance?: boolean }) {
  return <div className="table-wrap"><table>
    <thead><tr><th>Reference</th><th>Record</th><th>Client / Supplier</th><th>Date</th><th>Status</th>
      <th className="money">{showBalance ? "Outstanding" : `Amount (${currency()})`}</th></tr></thead>
    <tbody>{rows.length ? rows.map(record => <tr key={record.id}>
      <td><Link className="record-link" href={`/records/${record.kind}/${record.id}`}>{documentNumber(record)}</Link></td>
      <td><strong>{record.title}</strong><small>{record.subtype || kinds[record.kind].label}</small>{record.job_number && record.job_id && <small><Link href={`/records/job/${record.job_id}`}>{record.job_number}</Link></small>}</td>
      <td>{record.party_name || record.employee_name || "—"}</td><td>{record.entry_date}</td>
      <td><Badge value={record.status} /> {["invoice", "bill"].includes(record.kind) && <Badge value={invoicePaymentStatus(record, record.balance ?? undefined)} />} {record.kind === "job" && <Badge value={record.progress} />}</td>
      <td className="money">{record.kind === "job" || record.kind === "leave" ? "—" : formatMoney(showBalance ? record.balance ?? 0 : record.amount)}</td>
    </tr>) : <tr><td className="empty" colSpan={6}>No matching records.</td></tr>}</tbody>
  </table></div>;
}
