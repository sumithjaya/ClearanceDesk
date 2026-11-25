import type { Pool, PoolClient } from "pg";
import type { Entry } from "./domain";

type Movement = Pick<Entry,"id"|"kind"|"serial"|"document_number"|"title"> & {
  posting_id:string;posted_on:string;reversal_of:string|null;debit:string;credit:string;
};

export async function partyStatement(db: Pool | PoolClient, party: string, payable: boolean, from: string, to: string) {
  if (from > to) throw new Error("The start date must be on or before the end date.");
  // Read a single snapshot, including reversals and advances, from the posted ledger.
  const { rows } = await db.query<Movement>(
    `SELECT e.id,e.kind,e.serial,e.document_number,e.title,p.id AS posting_id,p.posted_on,p.reversal_of,
       sum(l.debit)::text AS debit,sum(l.credit)::text AS credit
     FROM postings p JOIN posting_lines l ON l.posting_id=p.id
     JOIN accounts a ON a.id=l.account_id JOIN entries e ON e.id=p.entry_id
     JOIN parties party ON party.id=e.party_id
     WHERE e.party_id=$1 AND party.kind=$2 AND a.code=ANY($3::text[]) AND p.posted_on <= $4
     GROUP BY p.id,e.id ORDER BY p.posted_on,p.created_at,p.id`,
    [party,payable ? "supplier" : "client",payable ? ["2000","1150"] : ["1100","2100"],to],
  );
  let opening=0n, balance=0n, debit=0n, credit=0n;
  const movements: (Movement & {balance:string})[]=[];
  for (const row of rows) {
    const change = payable ? BigInt(row.credit)-BigInt(row.debit) : BigInt(row.debit)-BigInt(row.credit);
    balance += change;
    if (row.posted_on < from) { opening=balance; continue; }
    debit += BigInt(row.debit); credit += BigInt(row.credit);
    movements.push({...row,balance:balance.toString()});
  }
  return {opening:opening.toString(),closing:balance.toString(),debit:debit.toString(),credit:credit.toString(),movements};
}
