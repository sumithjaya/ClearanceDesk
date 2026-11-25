import type { PoolClient } from "pg";
import { businessToday, documentNumber, type Entry, type InvoiceLine } from "./domain";

// The job lock serializes automatic generation and prevents duplicate invoices.
export async function syncJobInvoice(client: PoolClient, jobId: string, actor: string) {
  const { rows: [job] } = await client.query<Entry>("SELECT * FROM entries WHERE id=$1 AND kind='job' FOR UPDATE", [jobId]);
  if (!job?.party_id) return;
  const { rows: invoices } = await client.query<Entry>("SELECT * FROM entries WHERE job_id=$1 AND kind='invoice' ORDER BY serial FOR UPDATE", [jobId]);
  if (invoices.some(row => row.status !== "draft" && row.party_id !== job.party_id)) throw new Error("Reopen the job invoices before changing the client.");
  const draft = invoices.find(row => row.status === "draft" && row.details.generatedInvoice);
  const billed = new Set(invoices.filter(row => row.id !== draft?.id).flatMap(row => (row.details.invoiceLines ?? []).flatMap(line => line.source ? [line.source] : [])));
  const { rows: costs } = await client.query<Entry>(`SELECT e.* FROM entries e WHERE e.job_id=$1 AND e.status='approved'
    AND (e.kind IN ('bill','petty_cash','settlement') OR (e.kind='voucher' AND e.subtype='Direct Job Expense')
      OR (e.kind='transport' AND coalesce((e.details->>'billable')::boolean,false)))
    AND NOT EXISTS (SELECT 1 FROM entries t WHERE t.id=e.source_id AND t.kind='transport' AND coalesce((t.details->>'billable')::boolean,false))
    ORDER BY e.serial`, [jobId]);
  // Linked transport is represented by the transport record, never also by its payment.
  const lines: InvoiceLine[] = [
    ...(draft?.details.invoiceLines ?? []).filter(line => !line.source),
    ...costs.filter(row => !billed.has(row.id)).map(row => ({description: `${documentNumber(row)} · ${row.title}`, amount: row.amount, source: row.id})),
  ];
  if (!draft && invoices.length && !lines.length) return;
  const details = { ...draft?.details, generatedInvoice: true, invoiceLines: lines };
  const amount = lines.reduce((sum,line) => sum + BigInt(line.amount), 0n).toString();
  let invoice = draft;
  if (draft) {
    if (draft.party_id !== job.party_id && invoices.some(row => row.status !== 'draft')) throw new Error("Reopen the job invoices before changing the client.");
    if (draft.amount === amount && draft.party_id === job.party_id && JSON.stringify(draft.details) === JSON.stringify(details)) return;
    const result = await client.query<Entry>("UPDATE entries SET amount=$2,details=$3,party_id=$4,version=version+1,updated_at=now() WHERE id=$1 RETURNING *", [draft.id,amount,details,job.party_id]);
    invoice = result.rows[0];
  } else {
    const result = await client.query<Entry>(`INSERT INTO entries(kind,job_id,party_id,creator,title,entry_date,due_on,amount,details)
      SELECT 'invoice',$1,$2,$3,$4,$5::date,$5::date+terms_days,$6,$7 FROM parties WHERE id=$2 RETURNING *`,
      [jobId,job.party_id,job.creator,`Client invoice for ${documentNumber(job)}`,businessToday(),amount,details]);
    invoice = result.rows[0];
  }
  await client.query("INSERT INTO audit_events(entry_id,actor,action,revision) VALUES ($1,$2,'Generated job invoice charges',$3)", [invoice.id,actor,invoice.revision]);
}
