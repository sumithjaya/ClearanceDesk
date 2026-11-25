import Link from "next/link";
import type { Member } from "@/lib/auth";
import { pendingPayments } from "@/lib/payment-reminders";
import { businessToday, documentNumber, formatMoney } from "@/lib/domain";
import { Badge } from "./records";

export async function PaymentReminders({member}:{member:Member}) {
  const rows = await pendingPayments(member);
  const today = businessToday();
  return <section className="section">
    <div className="section-head"><h2>Payments & IOUs due</h2></div>
    <div className="table-wrap"><table>
      <thead><tr><th>Reference</th><th>Supplier / Employee</th><th>Due date</th><th>Status</th><th className="money">Outstanding</th></tr></thead>
      <tbody>{rows.length ? rows.map(row => <tr key={row.id}>
        <td><Link href={`/records/${row.kind}/${row.id}`}>{documentNumber(row)}</Link><small>{row.title}</small></td>
        <td>{row.recipient}</td><td>{row.due_on}</td>
        <td><Badge value={row.due_on! < today ? "Overdue" : row.due_on === today ? "Due today" : "Upcoming"} />
          {row.last_reminded && <small>Reminded {new Intl.DateTimeFormat("en",{
            timeZone:process.env.AGENCY_TIMEZONE || "Asia/Colombo",dateStyle:"medium",
          }).format(row.last_reminded)}</small>}</td>
        <td className="money">{formatMoney(row.balance)}</td>
      </tr>) : <tr><td className="empty" colSpan={5}>No payments or staff advances due for your review.</td></tr>}</tbody>
    </table></div>
  </section>;
}
