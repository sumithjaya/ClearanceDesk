import Link from "next/link";
import { notFound } from "next/navigation";
import { changeRecord, generateJobInvoice } from "@/app/actions";
import { setPaymentHold } from "@/app/directory-actions";
import { ActionForm } from "@/components/action-form";
import { EntryEditor } from "@/components/entry-editor";
import { ImportJobSummary } from "@/components/import-job-summary";
import { PaymentAllocations } from "@/components/payment-allocations";
import { PayrollEditor, PayrollSummary } from "@/components/payroll";
import { JournalLines } from "@/components/journal-lines";
import { PrintButton } from "@/components/print-button";
import { Badge, PageHeader, RecordsTable, type EntryRow } from "@/components/records";
import { requireMember } from "@/lib/auth";
import { pool } from "@/lib/db";
import { advanceAllocations, invoicePaymentStatus, documentNumber, formatMoney, isKind, kinds, type Entry, type Kind } from "@/lib/domain";
import { editorProps } from "@/lib/editor";
import { getEntry } from "@/lib/entries";
import { canCreate, canEdit, canRead, canReopen, canReview } from "@/lib/permissions";

type HistoryEvent = { id: string; actor: string; action: string; reason?: string; revision: number; created_at: Date; snapshot?: Entry };
type Attachment = { id: string; filename: string; revision_added: number; revision_removed: number | null };

export default async function RecordDetail({ params, searchParams }: {
  params: Promise<{ kind: string; id: string }>; searchParams: Promise<{ tab?: string; edit?: string; print?: string }>;
}) {
  const [{ kind, id }, search, member] = await Promise.all([params, searchParams, requireMember()]);
  if (!isKind(kind)) notFound();
  const entry = await getEntry(id, member);
  if (!entry || entry.kind !== kind) notFound();
  const document = documentNumber(entry);
  const editable = canEdit(member, entry);
  const {rows:[policy]} = await pool.query("SELECT approval_required FROM document_number_settings WHERE kind=$1", [kind]);
  const approvalRequired = policy?.approval_required !== false;
  if (search.edit) {
    if (!editable) notFound();
    return <><PageHeader title={`Edit ${document}`} eyebrow={kinds[kind].plural} />
      {kind === "payroll" ? <PayrollEditor month={entry.entry_date} entry={entry} /> : <EntryEditor {...await editorProps(kind, entry)} />}</>;
  }
  const base = `/records/${kind}/${id}`;
  const [party, employee, parent, related, history, files, open] = await Promise.all([
    entry.party_id ? pool.query<{ name: string }>("SELECT name FROM parties WHERE id=$1", [entry.party_id]) : null,
    entry.employee_id ? pool.query<{ full_name: string }>("SELECT full_name FROM employees WHERE id=$1", [entry.employee_id]) : null,
    entry.job_id ? pool.query<Entry>("SELECT id,kind,serial,document_number,title FROM entries WHERE id=$1", [entry.job_id]) : null,
    kind === "job" ? pool.query<EntryRow>(
      "SELECT e.*,p.name AS party_name,o.balance::text FROM entries e LEFT JOIN parties p ON p.id=e.party_id LEFT JOIN open_entries o ON o.id=e.id WHERE e.job_id=$1 ORDER BY e.serial DESC", [id],
    ) : null,
    pool.query<HistoryEvent>("SELECT * FROM audit_events WHERE entry_id=$1 ORDER BY id DESC", [id]),
    pool.query<Attachment>("SELECT id,filename,revision_added,revision_removed FROM attachments WHERE entry_id=$1 ORDER BY revision_added,filename", [id]),
    ["invoice","bill"].includes(kind) ? pool.query<{ balance: string }>("SELECT balance::text FROM open_entries WHERE id=$1", [id]) : null,
  ]);
  const relatedRows = (related?.rows ?? []).filter(row => canRead(member, row.kind, row.creator));
  const client = party?.rows[0]?.name;
  const employeeName = employee?.rows[0]?.full_name;
  const linkedJob = parent?.rows[0];
  const source = entry.source_id ? await getEntry(entry.source_id,member) : undefined;
  const costs = kind === "transport" ? await pool.query<EntryRow>(
    "SELECT e.*,p.name AS party_name FROM entries e LEFT JOIN parties p ON p.id=e.party_id WHERE e.source_id=$1 ORDER BY e.serial DESC",[entry.id],
  ) : null;
  const balance = open?.rows[0]?.balance;
  const invoiceItems = kind === "invoice" && <section className="panel"><h2>Charges and expenses</h2>
    <table><thead><tr><th>Description</th><th>Amount</th></tr></thead><tbody>
      {(entry.details.invoiceLines?.length ? entry.details.invoiceLines : [{description: entry.title, amount: entry.amount}]).map((line,index) => <tr key={index}><td>{line.description}</td><td>{formatMoney(line.amount)}</td></tr>)}
    </tbody><tfoot><tr><th>Total</th><th>{formatMoney(entry.amount)}</th></tr></tfoot></table>
    <p>Payment status: <Badge value={invoicePaymentStatus(entry,balance)} /></p>
    {entry.due_on && <p>Due date: {entry.due_on}</p>}
    {balance !== undefined && <p>Paid: {formatMoney(BigInt(entry.amount)-BigInt(balance))} · Outstanding: {formatMoney(balance)}</p>}
  </section>;
  const printable = ["receipt", "voucher", "invoice"].includes(kind) && entry.status === "approved";
  if (search.print) {
    if (!printable) notFound();
    return <><PageHeader title={advanceAllocations.includes(entry.subtype ?? "") ? "Advance Allocation" : kinds[kind].label} description={process.env.AGENCY_NAME || "ClearanceDesk"} action={<PrintButton />} />
      <section className="panel"><dl className="detail-list">
        <div><dt>Document number</dt><dd>{document}</dd></div><div><dt>Revision</dt><dd>{entry.revision}</dd></div>
        <div><dt>Date</dt><dd>{entry.entry_date}</dd></div><div><dt>Job</dt><dd>{linkedJob ? documentNumber(linkedJob) : "—"}</dd></div>
        <div><dt>Type</dt><dd>{entry.subtype}</dd></div><div><dt>Amount</dt><dd>{formatMoney(entry.amount)}</dd></div>
        <div><dt>Party</dt><dd>{client || employeeName || "—"}</dd></div><div><dt>Method</dt><dd>{advanceAllocations.includes(entry.subtype ?? "") ? "Applied existing advance — no cash movement" : entry.details.method}</dd></div>
        <div><dt>Reference</dt><dd>{entry.details.reference || "—"}</dd></div><div><dt>{entry.automatically_finalized ? "Finalized by (approval disabled)" : "Approved by"}</dt><dd>{entry.approved_by}</dd></div>
        <div><dt>Description</dt><dd>{entry.title}</dd></div><div><dt>Notes</dt><dd>{entry.notes || "—"}</dd></div>
        {entry.details.additionalCost !== undefined && <><div><dt>Base amount</dt><dd>{formatMoney(entry.details.baseAmount ?? entry.amount)}</dd></div><div><dt>Additional cost</dt><dd>{formatMoney(entry.details.additionalCost)}</dd></div></>}
      </dl></section>{invoiceItems}<PaymentAllocations entry={entry} member={member}/>
    </>;
  }
  const tabs = [
    ["overview", "Overview"], ...(kind === "job" ? [["customs", "Import Declaration"]] : []),
    ...(kind === "job" ? [["transport", "Transport"], ["documents", "Receipts & Vouchers"], ["billing", "Invoices & Bills"], ["settlements", "Advances & Settlements"]] : []),
    ["attachments", "Attachments"], ["history", "History"],
  ];
  const tab = tabs.some(([key]) => key === search.tab) ? search.tab : "overview";
  const attachmentList = (includeRemoved = false) => <ul className="list">
    {files.rows.filter(file => includeRemoved || !file.revision_removed).map(file => <li key={file.id}>
      <a href={`/api/attachments/${file.id}`}>{file.filename}</a>
      {file.revision_removed ? <small>Removed in revision {file.revision_removed}</small>
        : editable && tab === "attachments" && <form method="post" action={`/api/records/${id}/attachments`}>
          <input type="hidden" name="remove" value={file.id} /><button className="button danger">Remove</button>
        </form>}
    </li>)}
    {!files.rows.some(file => includeRemoved || !file.revision_removed) && <li className="muted">No attachments.</li>}
  </ul>;
  let relatedKinds: Kind[] = [];
  if (tab === "transport") relatedKinds = ["transport"];
  else if (tab === "documents") relatedKinds = ["receipt", "voucher"];
  else if (tab === "billing") relatedKinds = ["invoice", "bill"];
  const totals = relatedRows.filter(row => row.status === "approved").reduce((result, row) => {
    if (advanceAllocations.includes(row.subtype ?? "")) return result;
    if (row.kind === "receipt") result.receipts += BigInt(row.amount);
    if (row.kind === "voucher") result.vouchers += BigInt(row.amount);
    return result;
  }, { receipts: 0n, vouchers: 0n });
  const isReviewer = canReview(member, kind) && entry.creator !== member.email && entry.submitter !== member.email;
  const showReview = entry.status === "submitted" && canReview(member, kind);
  const move = kind === "job" && entry.status === "approved" && entry.progress !== "closed" &&
    (entry.creator === member.email || canReview(member, "job"));
  return <>
    <PageHeader eyebrow={kinds[kind].plural} title={entry.title} description={`${document} · Revision ${entry.revision}`}
      action={<><Badge value={entry.status} />{kind === "job" && <Badge value={entry.progress} />}
        {editable && <Link className="button" href={`${base}?edit=1`}>Edit Draft</Link>}
        {printable && <Link className="button" href={`${base}?print=1`}>Print View</Link>}</>} />
    {entry.automatically_finalized && <p className="notice">Finalized on submission by {entry.approved_by}. Separate approval was disabled for this document type.</p>}
    <nav className="tabs" aria-label="Record sections">{tabs.map(([key, label]) => (
      <Link key={key} href={`${base}?tab=${key}`} aria-current={key === tab ? "page" : undefined}>{label}</Link>
    ))}</nav>
    {tab === "customs" && <ImportJobSummary data={entry.details.importDeclaration}/>}
    {tab === "overview" && <div className="detail-grid">
      <div>
        <section className="panel"><h2>Record details</h2><dl className="detail-list">
          <div><dt>Date</dt><dd>{entry.entry_date}</dd></div>
          <div><dt>Type</dt><dd>{entry.subtype || kinds[kind].label}</dd></div>
          {client && <div><dt>Client or supplier</dt><dd>{client}</dd></div>}
          {employeeName && <div><dt>Employee</dt><dd>{employeeName}</dd></div>}
          {linkedJob && <div><dt>Job</dt><dd><Link href={`/records/job/${linkedJob.id}`}>{documentNumber(linkedJob)}</Link></dd></div>}
          {source && <div><dt>Source document</dt><dd><Link href={`/records/${source.kind}/${source.id}`}>{documentNumber(source)}</Link></dd></div>}
          {kind !== "job" && kind !== "leave" && <div><dt>Amount</dt><dd>{formatMoney(entry.amount)}</dd></div>}
          {entry.details.additionalCost !== undefined && <><div><dt>Base amount</dt><dd>{formatMoney(entry.details.baseAmount ?? entry.amount)}</dd></div><div><dt>Additional cost</dt><dd>{formatMoney(entry.details.additionalCost)}</dd></div></>}
          {entry.due_on && <div><dt>Due date</dt><dd>{entry.due_on}</dd></div>}
          {kind === "bill" && <div><dt>Payment status</dt><dd><Badge value={invoicePaymentStatus(entry,balance)} /></dd></div>}
          {kind === "bill" && balance !== undefined && <div><dt>Paid</dt><dd>{formatMoney(BigInt(entry.amount)-BigInt(balance))}</dd></div>}
          {balance && <div><dt>Outstanding</dt><dd>{formatMoney(balance)}</dd></div>}
          {kind === "job" && <>
            <div><dt>Shipment reference</dt><dd>{entry.details.shipment || "—"}</dd></div>
            <div><dt>Customs reference</dt><dd>{entry.details.customs || "—"}</dd></div>
          </>}
          {kind === "transport" && <>
            <div><dt>Route or driver</dt><dd>{entry.details.route || "—"}</dd></div>
            <div><dt>Charge to client</dt><dd>{entry.details.billable ? "Yes" : "No"}</dd></div>
          </>}
          {kind === "leave" && <div><dt>End date</dt><dd>{entry.details.leave_end || "—"}</dd></div>}
          {entry.details.method && <div><dt>Payment method</dt><dd>{entry.details.method}</dd></div>}
          {entry.details.reference && <div><dt>Payment reference</dt><dd>{entry.details.reference}</dd></div>}
          <div><dt>Notes</dt><dd>{entry.notes || "—"}</dd></div>
        </dl></section>
        {invoiceItems}
        <PaymentAllocations entry={entry} member={member}/>
        {kind === "job" && <section className="panel stack"><h2>Job finances</h2>
          {canCreate(member, "invoice") && <ActionForm action={generateJobInvoice.bind(null, id)}><button className="button primary">Generate / Update Client Invoice</button></ActionForm>}
          <RecordsTable rows={relatedRows.filter(row => row.kind === "invoice")} />
          <dl className="detail-list">
            <div><dt>Approved receipts</dt><dd>{formatMoney(totals.receipts)}</dd></div>
            <div><dt>Approved payments</dt><dd>{formatMoney(totals.vouchers)}</dd></div>
            <div><dt>Net cash</dt><dd>{formatMoney(totals.receipts - totals.vouchers)}</dd></div>
          </dl>
          <div className="actions">{(["receipt", "voucher", "transport"] as const).map(type =>
            <Link key={type} className="button" href={`/records/${type}/new?job=${id}`}>Add {kinds[type].label}</Link>)}
            <Link className="button" href={`${base}?tab=attachments`}>Attachments</Link>
          </div>
        </section>}
      </div>
      <div>
        {(editable || showReview || canReopen(member, entry) || move) && <section className="panel"><h2>Workflow</h2>
          <ActionForm action={changeRecord.bind(null, id)}>
            <input type="hidden" name="version" value={entry.version} />
            {(showReview || canReopen(member, entry) || (editable && !approvalRequired)) && <label>Reason
              <textarea rows={3} name="reason" placeholder="Required to return, reopen, or override credit" />
            </label>}
            <div className="actions">
              {editable && <button className="button primary" name="action" value="submit">{approvalRequired ? "Submit for Approval" : "Submit & Finalize"}</button>}
              {showReview && <>
                {isReviewer && <button className="button primary" name="action" value="approve">Approve</button>}
                <button className="button" name="action" value="return">Return to Draft</button>
              </>}
              {canReopen(member, entry) && <button className="button danger" name="action" value="reopen">Reopen</button>}
              {move && <button className="button" name="action" value="progress">
                Mark {entry.progress === "opened" ? "Filed" : entry.progress === "filed" ? "Cleared" : "Closed"}
              </button>}
            </div>
          </ActionForm>
        </section>}
        <section className="panel"><h2>Supporting files</h2>{attachmentList()}</section>
        {kind === "invoice" && entry.status === "approved" && <section className="panel stack"><h2>Payment reminders</h2>
          <div className="actions">{balance && BigInt(balance) > 0n && <Link className="button" href={`/accounts/reminders?invoice=${entry.id}`}>Preview Email</Link>}
            <Link className="button" href={`/accounts/reminders?view=history&invoice=${entry.id}`}>Reminder History</Link>
          </div>
          <ActionForm action={setPaymentHold.bind(null, entry.id)}>
            <input type="hidden" name="hold" value={String(!entry.payment_hold)} />
            <label>Reason<input name="reason" required maxLength={500} /></label>
            <div><button className="button">{entry.payment_hold ? "Resume Reminders" : "Pause Reminders"}</button></div>
          </ActionForm>
        </section>}
        {entry.status === "draft" && history.rows[0]?.action === "return" &&
          <p className="notice">Returned for correction. {history.rows[0].reason}</p>}
      </div>
    </div>}
    {kind === "payroll" && tab === "overview" && <PayrollSummary entry={entry} />}
    {kind === "journal" && tab === "overview" && <JournalLines entry={entry} />}
    {costs && tab === "overview" && <section className="section">
      <div className="section-head"><h2>Linked financial documents</h2></div>
      <RecordsTable rows={costs.rows.filter(row=>canRead(member,row.kind,row.creator))} />
    </section>}
    {relatedKinds.length > 0 && <>
      <div className="actions pagination">{relatedKinds.filter(type => canCreate(member, type)).map(type =>
        <Link key={type} className="button" href={`/records/${type}/new?job=${id}`}>Add {kinds[type].label}</Link>)}</div>
      <RecordsTable rows={relatedRows.filter(row => relatedKinds.includes(row.kind))} />
    </>}
    {kind === "job" && tab === "settlements" && <>
      <section className="panel"><h2>Job advances and settlements</h2><p>Track staff advances, settlement expenses and refunds linked to this customer job.</p><div className="actions">
        <Link className="button" href={`/records/voucher/new?job=${id}&subtype=Staff%20Advance%20%2F%20IOU`}>Add Staff Advance</Link>
        {canCreate(member,"settlement") && <Link className="button" href={`/records/settlement/new?job=${id}`}>Add Settlement</Link>}
        <Link className="button" href={`/records/receipt/new?job=${id}&subtype=Staff%20Advance%20Refund`}>Add Advance Refund</Link>
      </div></section>
      <RecordsTable rows={relatedRows.filter(row=>row.kind === "settlement" || row.subtype === "Staff Advance / IOU" || row.subtype === "Staff Advance Refund")}/>
    </>}
    {tab === "attachments" && <section className="panel stack"><h2>Attachments</h2>{attachmentList()}
      {editable && <form className="stack" action={`/api/records/${id}/attachments`} method="post" encType="multipart/form-data">
        <label>Supporting file<input type="file" name="file" required accept=".pdf,.png,.jpg,.jpeg" /></label>
        <p className="hint">PDF, JPEG or PNG up to 4 MiB.</p><div><button className="button primary">Attach File</button></div>
      </form>}
    </section>}
    {tab === "history" && <>
      <div className="table-wrap"><table><thead><tr><th>Action</th><th>Actor</th><th>Revision</th><th>Date</th><th>Reason</th></tr></thead>
        <tbody>{history.rows.map(event => <tr key={event.id}>
          <td>{event.action}{event.snapshot && <details><summary>Saved revision</summary>
            <p>{event.snapshot.title} · {event.snapshot.entry_date}</p><p>{event.snapshot.notes || "No notes"}</p>
            {kind !== "job" && kind !== "leave" && <p>{formatMoney(event.snapshot.amount)}</p>}
          </details>}</td><td>{event.actor}</td><td>{event.revision}</td>
          <td>{event.created_at.toISOString().slice(0, 16).replace("T", " ")} UTC</td><td>{event.reason || "—"}</td>
        </tr>)}</tbody></table></div>
      <section className="panel pagination"><h2>Attachment history</h2>{attachmentList(true)}</section>
    </>}
  </>;
}
