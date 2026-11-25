import type { Pool, PoolClient } from "pg";

export async function bankSummary(db: Pool | PoolClient, statementId: string) {
  const { rows: [statement] } = await db.query<{account_id:string;ending_on:string;closing:string}>(
    "SELECT account_id,ending_on,closing FROM bank_statements WHERE id=$1", [statementId],
  );
  if (!statement) throw new Error("Statement unavailable.");
  const { rows } = await db.query<{posting_id:string;line_no:number;posted_on:string;title:string;amount:string;outstanding:boolean}>(
    `SELECT l.posting_id,l.line_no,p.posted_on,(l.debit-l.credit)::text AS amount,
      CASE WHEN e.kind='payroll' THEN 'Payroll summary' ELSE e.title END AS title,
      (s.id IS NULL OR s.ending_on > $2 OR (s.id <> $3 AND s.finalized_at IS NULL)) AS outstanding
     FROM posting_lines l JOIN postings p ON p.id=l.posting_id
     JOIN entries e ON e.id=p.entry_id
     LEFT JOIN bank_statement_lines b ON b.posting_id=l.posting_id AND b.line_no=l.line_no
     LEFT JOIN bank_statements s ON s.id=b.statement_id
     WHERE l.account_id=$1 AND p.posted_on <= $2 ORDER BY p.posted_on,l.posting_id,l.line_no`,
    [statement.account_id,statement.ending_on,statementId],
  );
  const ledger = rows.reduce((sum,row) => sum + BigInt(row.amount),0n);
  const outstanding = rows.filter(row => row.outstanding);
  const uncleared = outstanding.reduce((sum,row) => sum + BigInt(row.amount),0n);
  return { ledger:ledger.toString(), outstanding, uncleared:uncleared.toString(),
    adjusted:(ledger-uncleared).toString(), difference:(ledger-uncleared-BigInt(statement.closing)).toString() };
}
