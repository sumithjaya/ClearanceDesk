import Link from "next/link";
import { requireMember } from "@/lib/auth";
import { pool } from "@/lib/db";
import { documentNumber, type Entry } from "@/lib/domain";
import { PageHeader, Badge } from "@/components/records";
import { canEdit } from "@/lib/permissions";

export default async function Page({searchParams}:{searchParams:Promise<{q?:string;page?:string}>}) {
  const [filters,member]=await Promise.all([searchParams,requireMember()]);
  const q=(filters.q || '').trim().slice(0,120), page=Math.max(1,Math.min(100000,parseInt(filters.page || '1',10)||1));
  const {rows}=await pool.query<Entry & {party_name:string}>(`SELECT e.*,p.name AS party_name FROM entries e LEFT JOIN parties p ON p.id=e.party_id
    WHERE e.kind='job' AND ($1='' OR concat_ws(' ',e.document_number,e.title,p.name,e.details->>'customs',e.details->>'shipment') ILIKE '%'||$1||'%')
    ORDER BY e.serial DESC LIMIT 51 OFFSET $2`,[q,(page-1)*50]);
  const href=(p:number)=>`/customs/cusdec?${new URLSearchParams({q,page:String(p)})}`;
  return <><PageHeader title="CusDec Declarations" eyebrow="Customs & Freight Clearance" description="Declaration register, preparation and tracking for Sri Lanka import jobs. Clearance progress is recorded by your team; it is not a live customs response." action={<Link className="button primary" href="/records/job/new">New Import Job</Link>}/>
    <form className="filters"><label>Search declarations<input name="q" defaultValue={q} placeholder="Job, client, CusDec or shipment"/></label><button className="button">Search</button></form>
    <div className="table-wrap"><table><thead><tr><th>Job</th><th>Client</th><th>CusDec reference</th><th>Goods items</th><th>Internal status</th><th>Clearance progress</th><th>Action</th></tr></thead><tbody>{rows.slice(0,50).map(row=><tr key={row.id}><td><Link href={`/records/job/${row.id}`}>{documentNumber(row)}</Link><small>{row.title}</small></td><td>{row.party_name || '—'}</td><td>{row.details.customs || 'Not entered'}</td><td>{row.details.importDeclaration?.items.length ?? 0}</td><td><Badge value={row.status}/></td><td><Badge value={row.progress}/></td><td><Link href={`/records/job/${row.id}?tab=customs`}>View Declaration</Link>{canEdit(member,row) && <small><Link href={`/records/job/${row.id}?edit=1`}>Prepare / Edit</Link></small>}</td></tr>)}{!rows.length && <tr><td colSpan={7} className="empty">No matching import jobs. Create an import job to capture its declaration.</td></tr>}</tbody></table></div>
    {(page>1 || rows.length>50) && <div className="actions pagination">{page>1 && <Link href={href(page-1)}>Previous</Link>}<span>Page {page}</span>{rows.length>50 && <Link href={href(page+1)}>Next</Link>}</div>}
  </>;
}
