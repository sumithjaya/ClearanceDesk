import type { Pool, PoolClient } from "pg";
import type { Entry } from "./domain";

type LedgerRow = Pick<Entry,"id"|"kind"|"serial"|"document_number"|"title"> & {
  posting_id:string;line_no:number;debit:string;credit:string;name:string;code:string;
  posted_on:string;reversal_of:string|null;balance:string;
};
export async function generalLedger(db: Pool | PoolClient, from:string, to:string, account:string|null, requestedPage=1) {
  if (from > to) throw new Error("The start date must be on or before the end date.");
  const requested = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  // One database snapshot keeps page rows, running balances and period totals consistent.
  const {rows:[result]}=await db.query<{
    rows:LedgerRow[];opening:string;closing:string;debit:string;credit:string;count:string;
  }>(`WITH history AS (
    SELECT e.id,e.kind,e.serial,e.document_number,e.title,l.line_no,l.account_id,l.debit,l.credit,a.name,a.code,
      p.id AS posting_id,p.posted_on,p.created_at,p.reversal_of,
      sum(l.debit-l.credit) OVER (PARTITION BY l.account_id ORDER BY p.posted_on,p.created_at,p.id,l.line_no ROWS UNBOUNDED PRECEDING) AS balance
    FROM posting_lines l JOIN postings p ON p.id=l.posting_id
    JOIN entries e ON e.id=p.entry_id JOIN accounts a ON a.id=l.account_id
    WHERE p.posted_on <= $2 AND ($3::uuid IS NULL OR l.account_id=$3)
  ), period AS (SELECT * FROM history WHERE posted_on >= $1), totals AS (
    SELECT coalesce(sum(debit-credit) FILTER (WHERE posted_on < $1),0)::text AS opening,
      coalesce(sum(debit-credit),0)::text AS closing,
      coalesce(sum(debit) FILTER (WHERE posted_on >= $1),0)::text AS debit,
      coalesce(sum(credit) FILTER (WHERE posted_on >= $1),0)::text AS credit,
      count(*) FILTER (WHERE posted_on >= $1) AS count FROM history
  ), page AS (
    SELECT id,kind,serial::text,document_number,title,line_no,debit::text,credit::text,name,code,posting_id,posted_on,reversal_of,balance::text,
      row_number() OVER (ORDER BY posted_on,created_at,posting_id,line_no) AS position
    FROM period ORDER BY posted_on,created_at,posting_id,line_no LIMIT 100
    OFFSET (SELECT least(($4::bigint-1)*100,greatest((count-1)/100,0)*100) FROM totals)
  ) SELECT opening,closing,debit,credit,count::text,
    coalesce((SELECT jsonb_agg(page ORDER BY position) FROM page),'[]'::jsonb) AS rows FROM totals`,
    [from,to,account,Math.min(requested,1000000)]);
  const pages=Math.max(1,Math.ceil(Number(result.count)/100));
  return {...result,page:Math.min(requested,1000000,pages),pages};
}
