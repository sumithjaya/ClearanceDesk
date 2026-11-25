import { randomUUID } from "node:crypto";
import Link from "next/link";
import { z } from "zod";
import { queueManualReminder, updateReminderRules } from "@/app/reminder-actions";
import { pool } from "@/lib/db";
import { documentNumber, formatMoney, type Entry } from "@/lib/domain";
import { reminderPreview } from "@/lib/reminders";
import { ActionForm } from "./action-form";
import { Badge, PageHeader } from "./records";

export async function Reminders({ filters }: { filters: Record<string,string | undefined> }) {
  const view = filters.view === "settings" || filters.view === "history" ? filters.view : "upcoming";
  const invoice = z.uuid().safeParse(filters.invoice);
  const preview = invoice.success ? await reminderPreview(invoice.data) : null;
  const [settings, pending, history] = await Promise.all([
    pool.query<{ days_before: number; repeat_days: number; enabled: boolean }>("SELECT * FROM reminder_rules WHERE id"),
    view === "upcoming" ? pool.query<Entry & { balance: string; name: string; email: string | null; paused: boolean }>(
      `SELECT e.*,o.balance::text,p.name,p.email,p.reminders_paused AS paused
       FROM entries e JOIN open_entries o ON o.id=e.id JOIN parties p ON p.id=e.party_id
       WHERE e.kind='invoice' AND o.balance>0 ORDER BY e.due_on LIMIT 200`,
    ) : null,
    view === "history" ? pool.query<Entry & { delivery_id: string; recipient: string; state: string; error: string | null; created_at: Date }>(
      `SELECT e.id,e.serial,e.document_number,e.kind,d.id AS delivery_id,d.recipient,d.state,d.error,d.created_at
       FROM reminder_delivery d JOIN entries e ON e.id=d.entry_id
       WHERE ($1::uuid IS NULL OR e.id=$1) ORDER BY d.created_at DESC LIMIT 200`, [invoice.success ? invoice.data : null],
    ) : null,
  ]);
  const rule = settings.rows[0];
  return <>
    <PageHeader eyebrow="Accounts · Receivables" title="Email Reminders" />
    <nav className="tabs">{[["upcoming","Upcoming & Overdue"],["history","Reminder History"],["settings","Reminder Settings"]].map(([key,label]) =>
      <Link key={key} href={`/accounts/reminders?view=${key}`} aria-current={view === key ? "page" : undefined}>{label}</Link>,
    )}</nav>
    {view === "settings" && <section className="panel"><h2>Reminder schedule</h2>
      <ActionForm action={updateReminderRules}>
        <div className="grid-two">
          <label>Days before due<input name="days_before" type="number" min={0} max={90} defaultValue={rule.days_before} /></label>
          <label>Repeat every (days overdue)<input name="repeat_days" type="number" min={1} max={90} defaultValue={rule.repeat_days} /></label>
        </div>
        <label className="inline"><input type="checkbox" name="enabled" defaultChecked={rule.enabled} /> Send automatic client emails</label>
        <p className="hint">An email is also scheduled on the due date.</p>
        <div><button className="button primary">Save Schedule</button></div>
      </ActionForm>
    </section>}
    {preview && view === "upcoming" && <section className="panel stack"><h2>Preview email · {documentNumber(preview.data)}</h2>
      <p><strong>To</strong> {preview.data.email || "No billing email"}</p>
      <p><strong>Subject</strong> {preview.subject}</p>
      <p className="email-preview">{preview.body}</p>
      {preview.data.email && !preview.data.paused && !preview.data.payment_hold && <ActionForm action={queueManualReminder.bind(null, preview.data.id)}>
        <input type="hidden" name="nonce" value={randomUUID()} />
        <div><button className="button primary">Send Reminder</button></div>
      </ActionForm>}
    </section>}
    {pending && <div className="table-wrap"><table>
      <thead><tr><th>Invoice</th><th>Client</th><th>Due date</th><th className="money">Outstanding</th><th>Email status</th><th>Action</th></tr></thead>
      <tbody>{pending.rows.length ? pending.rows.map(row => <tr key={row.id}>
        <td><Link href={`/records/invoice/${row.id}`}>{documentNumber(row)}</Link></td><td>{row.name}</td><td>{row.due_on}</td>
        <td className="money">{formatMoney(row.balance)}</td>
        <td><Badge value={row.paused || row.payment_hold ? "Paused" : row.email ? "Ready" : "Missing email"} /></td>
        <td><Link href={`/accounts/reminders?invoice=${row.id}`}>Preview Email</Link></td>
      </tr>) : <tr><td colSpan={6} className="empty">No outstanding invoices.</td></tr>}</tbody>
    </table></div>}
    {history && <div className="table-wrap"><table><thead><tr><th>Date</th><th>Invoice</th><th>Recipient</th><th>Status</th></tr></thead>
      <tbody>{history.rows.length ? history.rows.map(row => <tr key={row.delivery_id}>
        <td>{row.created_at.toISOString().slice(0,10)}</td><td><Link href={`/records/invoice/${row.id}`}>{documentNumber(row)}</Link></td>
        <td>{row.recipient}</td><td><Badge value={row.state} />{row.error && <small>{row.error}</small>}</td>
      </tr>) : <tr><td colSpan={4} className="empty">No reminder activity yet.</td></tr>}</tbody>
    </table></div>}
  </>;
}
