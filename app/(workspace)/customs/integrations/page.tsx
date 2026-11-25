import Link from "next/link";
import { requireMember } from "@/lib/auth";
import { PageHeader } from "@/components/records";
export default async function Page(){
  await requireMember();
  return <><PageHeader title="ASYCUDA & ASYHUB" eyebrow="Customs & Freight Clearance" description="Customs connection status and the available declaration workflow."/>
    <section className="panel"><h2>Connection status</h2><p><strong>Not connected.</strong> ClearanceDesk currently captures Sri Lanka import data for manual review and entry. It does not submit declarations to ASYCUDA or ASYHUB, retrieve customs responses, or calculate live tariff duties.</p></section>
    <section className="panel"><h2>Available workflow</h2><ol><li>Create an import job and enter the declaration header and goods items.</li><li>Import structured goods rows from CSV and attach supporting documents.</li><li>Review the saved declaration, complete internal approval, and process the declaration in your customs system.</li><li>Record the CusDec, assessment and customs payment references on the job and update its clearance progress.</li></ol><div className="actions"><Link className="button primary" href="/records/job/new">Create Import Job</Link><Link className="button" href="/customs/cusdec">View CusDec Declarations</Link></div></section>
    <section className="panel"><h2>Connection requirements</h2><p>Live connectivity requires the agency’s authorized customs access, integration specifications and an approved test environment. Those details have not been configured.</p></section>
  </>;
}
