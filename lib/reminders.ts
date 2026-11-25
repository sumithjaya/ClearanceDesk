import { pool } from "./db";
import { documentNumber, formatMoney, type Entry } from "./domain";

export async function reminderPreview(id: string) {
  const { rows: [data] } = await pool.query<Entry & { balance: string; email: string | null; name: string; paused: boolean }>(
    `SELECT e.*,o.balance::text,p.email,p.name,p.reminders_paused AS paused
       FROM entries e JOIN open_entries o ON o.id=e.id JOIN parties p ON p.id=e.party_id
      WHERE e.kind='invoice' AND e.id=$1 AND o.balance>0`, [id],
  );
  if (!data) return null;
  const reference = documentNumber(data);
  return {
    data,
    subject: `Payment reminder · ${reference}`,
    body: `Hello ${data.name},\n\nInvoice ${reference} is due on ${data.due_on}. The outstanding amount is ${formatMoney(data.balance)}.\n\n${process.env.PAYMENT_INSTRUCTIONS || ""}\n\nThank you,\n${process.env.AGENCY_NAME || "ClearanceDesk"}`,
  };
}
