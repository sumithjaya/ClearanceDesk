import Link from "next/link";
import { pool } from "@/lib/db";
import type { Member } from "@/lib/auth";
import { canRead } from "@/lib/permissions";
import { documentNumber, formatMoney, type Entry } from "@/lib/domain";

export async function PaymentAllocations({entry,member}:{entry:Entry;member:Member}) {
  const allocations=entry.details.allocation ?? [];
  if(!allocations.length || !["receipt","voucher"].includes(entry.kind))return null;
  const {rows}=await pool.query<Entry>("SELECT id,kind,serial,document_number,title,creator FROM entries WHERE id=ANY($1::uuid[])",[allocations.map(row=>row.target)]);
  const targets=new Map(rows.map(row=>[row.id,row]));
  const total=allocations.reduce((sum,row)=>sum+BigInt(row.amount),0n);
  return <section className="panel"><h2>Payment allocations</h2>
    <p className="hint">{entry.status==="approved"?"Applied to the documents below.":"Proposed allocations. Balances change only after approval."}</p>
    <div className="table-wrap"><table><thead><tr><th>Invoice / bill</th><th>Description</th><th className="money">Allocated amount</th></tr></thead>
      <tbody>{allocations.map((row,index)=>{
        const target=targets.get(row.target);
        const readable=target && canRead(member,target.kind,target.creator);
        return <tr key={index}><td>{readable?<Link href={`/records/${target.kind}/${target.id}`}>{documentNumber(target)}</Link>:"Restricted document"}</td>
          <td>{readable?target.title:"Details require finance access"}</td><td className="money">{formatMoney(row.amount)}</td></tr>;
      })}</tbody><tfoot><tr><th colSpan={2}>Total allocated</th><th className="money">{formatMoney(total)}</th></tr></tfoot>
    </table></div>
  </section>;
}
