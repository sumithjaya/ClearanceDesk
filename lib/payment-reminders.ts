import { pool } from "./db";
import { businessToday, type Entry } from "./domain";
import { has, type Member } from "./auth";

export type PendingPayment = Pick<Entry,"id"|"kind"|"serial"|"document_number"|"title"|"due_on"> & {
  balance:string; recipient:string; last_reminded:Date|null;
};

export async function pendingPayments(member: Member) {
  const finance = has(member,"finance","finance_approver");
  const {rows} = await pool.query<PendingPayment>(
    `SELECT e.id,e.kind,e.serial,e.document_number,e.title,e.due_on,
       CASE WHEN e.kind='bill' THEN o.balance ELSE e.amount-coalesce(settlement.total,0) END::text AS balance,
       coalesce(p.name,emp.full_name,'') AS recipient,
       notification.last_reminded
     FROM entries e
     LEFT JOIN open_entries o ON o.id=e.id
     LEFT JOIN parties p ON p.id=e.party_id
     LEFT JOIN employees emp ON emp.id=e.employee_id
     CROSS JOIN reminder_rules rule
     LEFT JOIN LATERAL (
       SELECT sum(s.amount) AS total FROM entries s
       WHERE s.source_id=e.id AND s.status='approved' AND (s.kind='settlement' OR s.subtype='Staff Advance Refund')
     ) settlement ON true
     LEFT JOIN LATERAL (
       SELECT max(created_at) AS last_reminded FROM internal_reminders r WHERE r.entry_id=e.id
     ) notification ON true
     WHERE e.status='approved' AND e.due_on <= $1::date+rule.days_before
       AND ((e.kind='bill' AND $2::boolean AND o.balance>0) OR
         (e.kind='voucher' AND e.subtype='Staff Advance / IOU' AND ($2::boolean OR emp.email=$3)
           AND e.amount>coalesce(settlement.total,0)))
     ORDER BY e.due_on,e.serial LIMIT 100`,
    [businessToday(),finance,member.email],
  );
  return rows;
}
