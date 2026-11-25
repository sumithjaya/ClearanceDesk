import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
const timezone = process.env.AGENCY_TIMEZONE || 'Asia/Colombo';
const sender = process.env.EMAIL_FROM;
const apiKey = process.env.RESEND_API_KEY;
const currency = process.env.AGENCY_CURRENCY || 'LKR';
const agency = process.env.AGENCY_NAME || 'ClearanceDesk';
const instructions = process.env.PAYMENT_INSTRUCTIONS || '';
const once = process.argv.includes('--once');
let running = true;
process.on('SIGTERM', () => { running = false; });
process.on('SIGINT', () => { running = false; });

const schedule = `
  CASE WHEN due_on > today THEN 'before:' || due_on::text
       WHEN due_on = today THEN 'due:' || due_on::text
       ELSE 'overdue:' || due_on::text || ':' || ((today-due_on)/repeat_days)::text END
`;
const due = `(due_on=today+days_before OR due_on=today OR
              (due_on<today AND (today-due_on) % repeat_days=0))`;
const eligible = `
  SELECT e.id,e.due_on,o.balance,p.email,p.name,r.days_before,r.repeat_days,
         (now() AT TIME ZONE $1)::date AS today,e.serial
  FROM entries e JOIN open_entries o ON o.id=e.id JOIN parties p ON p.id=e.party_id
  CROSS JOIN reminder_rules r
  WHERE e.kind='invoice' AND o.balance>0 AND NOT e.payment_hold
    AND NOT p.reminders_paused AND p.email IS NOT NULL AND r.enabled
`;

async function scheduleReminders() {
  const candidates = await pool.query(
    `SELECT id, email, name, serial,due_on::text,balance::text,${schedule} AS milestone
       FROM (${eligible}) eligible WHERE ${due}`, [timezone],
  );
  const formatter = new Intl.NumberFormat('en', { style: 'currency', currency });
  const scale = 10 ** formatter.resolvedOptions().maximumFractionDigits;
  for (const row of candidates.rows) {
    const number = 'INV-' + row.serial.padStart(6, '0');
    const subject = `Payment reminder · ${number}`;
    const body = `Hello ${row.name},\n\nInvoice ${number} is due on ${row.due_on}. The outstanding amount is ${formatter.format(Number(row.balance) / scale)}.\n\n${instructions}\n\nThank you,\n${agency}`;
    await pool.query(
      `INSERT INTO reminder_delivery(entry_id,milestone,recipient,subject,body)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT (entry_id,milestone) DO NOTHING`,
      [row.id,row.milestone,row.email,subject,body],
    );
  }
  await pool.query(`
    INSERT INTO internal_reminders(entry_id,milestone)
    SELECT id,${schedule} FROM (
      SELECT e.id,e.due_on,r.days_before,r.repeat_days,(now() AT TIME ZONE $1)::date AS today
        FROM entries e CROSS JOIN reminder_rules r LEFT JOIN open_entries o ON o.id=e.id
       WHERE e.status='approved' AND (
          (e.kind='bill' AND o.balance>0) OR
          (e.kind='voucher' AND e.subtype='Staff Advance / IOU' AND e.amount > (
            SELECT coalesce(sum(amount),0) FROM entries s WHERE s.source_id=e.id AND s.status='approved'
              AND (s.kind='settlement' OR s.subtype='Staff Advance Refund')
          )))
    ) pending WHERE ${due} ON CONFLICT DO NOTHING`, [timezone]);
}

async function processQueue() {
  if (!apiKey || !sender || !instructions) return;
  await pool.query(`UPDATE reminder_delivery SET state='unknown',error='Delivery could not be confirmed'
    WHERE state IN ('queued','sending') AND first_attempt <= now()-interval '23 hours'`);
  for (let index = 0; index < 25 && running; index += 1) {
    const { rows: [item] } = await pool.query(`
      UPDATE reminder_delivery
        SET state='sending',attempted_at=now(),first_attempt=coalesce(first_attempt,now()),next_attempt=now()+interval '5 minutes'
      WHERE id=(SELECT id FROM reminder_delivery WHERE state IN ('queued','sending') AND next_attempt<=now()
        ORDER BY next_attempt,created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING *`);
    if (!item) break;
    const { rows: [invoice] } = await pool.query(`
      SELECT e.serial,e.due_on::text,o.balance::text,p.name,p.email,
        NOT e.payment_hold AND NOT p.reminders_paused AND p.active AND (r.enabled OR $2::boolean) AS sendable
      FROM entries e JOIN open_entries o ON o.id=e.id JOIN parties p ON p.id=e.party_id
      CROSS JOIN reminder_rules r WHERE e.id=$1 AND e.kind='invoice' AND o.balance>0`, [item.entry_id, !!item.requested_by]);
    if (!invoice || !invoice.sendable || invoice.email !== item.recipient) {
      await pool.query("UPDATE reminder_delivery SET state='skipped',error='Invoice was paid, paused, or the billing contact changed' WHERE id=$1", [item.id]);
      continue;
    }
    if (!item.send_payload) {
      const formatter = new Intl.NumberFormat('en', { style: 'currency', currency });
      const scale = 10 ** formatter.resolvedOptions().maximumFractionDigits;
      const number = 'INV-' + invoice.serial.padStart(6, '0');
      item.body = `Hello ${invoice.name},\n\nInvoice ${number} is due on ${invoice.due_on}. The outstanding amount is ${formatter.format(Number(invoice.balance) / scale)}.\n\n${instructions}\n\nThank you,\n${agency}`;
      item.send_payload = { from: sender, to: [item.recipient], subject: item.subject, text: item.body };
      await pool.query('UPDATE reminder_delivery SET body=$2,send_payload=$3 WHERE id=$1', [item.id,item.body,JSON.stringify(item.send_payload)]);
    }
    let response;
    try {
      response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json',
          'Idempotency-Key': `clearance-desk/reminder/${item.id}`,
        },
        body: JSON.stringify(item.send_payload),
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      await pool.query("UPDATE reminder_delivery SET error='Provider could not be reached. Retry scheduled.' WHERE id=$1", [item.id]);
      continue;
    }
    if (response.ok) {
      const result = await response.json();
      await pool.query("UPDATE reminder_delivery SET state='sent',provider_id=$2,error=NULL WHERE id=$1", [item.id,result.id]);
    } else if (response.status !== 429 && response.status !== 409 && response.status < 500) {
      await pool.query("UPDATE reminder_delivery SET state='failed',error=$2 WHERE id=$1",
        [item.id,`Email provider rejected the request (${response.status}).`]);
    } else {
      await pool.query("UPDATE reminder_delivery SET error=$2 WHERE id=$1",
        [item.id,`Email provider returned ${response.status}. Retry scheduled.`]);
    }
  }
}

try {
  do {
    try {
      await scheduleReminders();
      await processQueue();
    } catch (error) {
      console.error('Reminder worker failed', error);
      if (once) throw error;
    }
    if (!once && running) await delay(60000);
  } while (!once && running);
} finally {
  await pool.end();
}
