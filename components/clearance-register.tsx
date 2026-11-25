import Link from "next/link";
import { requireMember, has } from "@/lib/auth";
import { pool } from "@/lib/db";
import { PageHeader, RecordsTable, type EntryRow } from "./records";

const views = {
  "payment-requests": {title:"Job Payment Requests", description:"Draft and submitted job vouchers. Submit a draft to request approval; approved vouchers appear in Job Expenses & Payments.", kinds:["voucher"], subtype:"", pending:true, jobOnly:true, create:"/records/voucher/new?subtype=Direct%20Job%20Expense", action:"New Payment Request"},
  "job-expenses": {title:"Job Expenses & Payments", description:"Job-linked expenses, supplier bills, vouchers and settlements. Filter by approval status before reviewing totals.", kinds:["bill","voucher","petty_cash","settlement"], subtype:"",pending:false,jobOnly:true,create:"/records/voucher/new?subtype=Direct%20Job%20Expense",action:"New Job Expense"},
  "cash-advances": {title:"Field Cash Advances",description:"Staff advances and IOUs, with employee and settlement due dates on each record.",kinds:["voucher"],subtype:"Staff Advance / IOU",pending:false,jobOnly:false,create:"/records/voucher/new?subtype=Staff%20Advance%20%2F%20IOU",action:"New Cash Advance"},
  "job-settlements": {title:"Job Settlements",description:"Record expenses against an approved staff advance and link them to the clearance job.",kinds:["settlement"],subtype:"",pending:false,jobOnly:true,create:"/records/settlement/new",action:"New Settlement"},
  "top-ups": {title:"Petty Cash Top-ups",description:"Replenish petty cash through an approved payment voucher. Approval transfers the recorded amount to the petty-cash ledger.",kinds:["voucher"],subtype:"Petty Cash Replenishment",pending:false,jobOnly:false,create:"/records/voucher/new?subtype=Petty%20Cash%20Replenishment",action:"New Top-up"},
} as const;
export type ClearanceView=keyof typeof views;
export async function ClearanceRegister({view,searchParams}:{view:ClearanceView;searchParams:Promise<{q?:string;status?:string;page?:string}>}) {
  const member=await requireMember();
  const finance=has(member,"finance","finance_approver");
  const config=views[view];
  if(view==='job-settlements')await requireMember("finance","finance_approver");
  const filters=await searchParams;
  const q=(filters.q || "").trim().slice(0,120);
  const status=['draft','submitted',...(config.pending?[]:['approved'])].includes(filters.status || '') ? filters.status! : '';
  const page=Math.min(100000,Math.max(1,parseInt(filters.page || '1',10)||1));
  const {rows}=await pool.query<EntryRow>(`SELECT e.*,p.name AS party_name,emp.full_name AS employee_name,j.document_number AS job_number
    FROM entries e LEFT JOIN parties p ON p.id=e.party_id LEFT JOIN employees emp ON emp.id=e.employee_id LEFT JOIN entries j ON j.id=e.job_id
    WHERE e.kind=ANY($1::text[]) AND ($2='' OR e.subtype=$2) AND (NOT $3 OR e.status IN ('draft','submitted'))
    AND (NOT $4 OR e.job_id IS NOT NULL) AND ($5 OR e.kind NOT IN ('bill','petty_cash','settlement'))
    AND ($6='' OR e.status=$6) AND ($7='' OR concat_ws(' ',e.document_number,e.title,p.name,emp.full_name,j.document_number) ILIKE '%'||$7||'%')
    ORDER BY e.serial DESC LIMIT 51 OFFSET $8`,[[...config.kinds],config.subtype,config.pending,config.jobOnly,finance,status,q,(page-1)*50]);
  const base=view==='top-ups'?'/finance/petty-cash/top-ups':`/records/${view}`;
  const href=(p:number)=>`${base}?${new URLSearchParams({q,status,page:String(p)})}`;
  return <><PageHeader eyebrow="Clearance & Payments" title={config.title} description={config.description} action={<Link className="button primary" href={config.create}>{config.action}</Link>}/>
    <form className="filters"><label>Search<input name="q" defaultValue={q} placeholder="Document, job, party or employee"/></label><label>Status<select name="status" defaultValue={status}><option value="">All {config.pending?'pending ':''}statuses</option><option value="draft">Draft</option><option value="submitted">Submitted</option>{!config.pending && <option value="approved">Approved</option>}</select></label><button className="button">Filter</button><Link className="button" href={base}>Reset</Link></form>
    <RecordsTable rows={rows.slice(0,50)}/>
    {(page>1 || rows.length>50) && <div className="actions pagination">{page>1 && <Link href={href(page-1)}>Previous</Link>}<span>Page {page}</span>{rows.length>50 && <Link href={href(page+1)}>Next</Link>}</div>}
  </>;
}
