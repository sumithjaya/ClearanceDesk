import { pool } from "@/lib/db";
import { has, type Member } from "@/lib/auth";
import { formatMoney } from "@/lib/domain";
import { reviewCashCount } from "@/app/cash-actions";
import { ActionForm } from "./action-form";
import { Badge } from "./records";

export async function CashCountReviews({member,history}:{member:Member;history:boolean}) {
  if (!has(member,"finance_approver")) return null;
  const {rows}=await pool.query<{id:string;counted_on:string;creator:string;counted:string;expected:string;notes:string;status:string}>(
    `SELECT c.* FROM cash_counts c WHERE CASE WHEN $2 THEN EXISTS (
      SELECT 1 FROM audit_events a WHERE a.cash_count_id=c.id AND a.actor=$1 AND a.action IN ('Cash count approve','Cash count return')
    ) ELSE c.status='submitted' AND c.creator<>$1 END ORDER BY c.counted_on,c.created_at`,[member.email,history]);
  return <section className="section"><h2>Petty cash counts</h2>
    {!rows.length && <p className="panel">{history ? "No cash counts reviewed yet." : "No cash counts waiting for your review."}</p>}
    {rows.map(count=><section className="panel" key={count.id}>
      <h3>{count.counted_on} · {count.creator}</h3><Badge value={count.status} />
      <p>Counted {formatMoney(count.counted)} · Expected {formatMoney(count.expected)} · Difference {formatMoney(BigInt(count.counted)-BigInt(count.expected))}</p>
      <p>{count.notes}</p>
      {!history && <ActionForm action={reviewCashCount.bind(null,count.id)}>
        <label>Return reason<input name="reason" maxLength={1000} /></label>
        <div className="actions"><button className="button primary" name="action" value="approve">Approve</button><button className="button" name="action" value="return">Return</button></div>
      </ActionForm>}
    </section>)}
  </section>;
}
