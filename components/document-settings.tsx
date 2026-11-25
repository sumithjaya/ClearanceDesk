import { pool } from "@/lib/db";
import { kinds, type Kind } from "@/lib/domain";
import { saveDocumentSettings } from "@/app/settings-actions";
import { ActionForm } from "./action-form";

export async function DocumentSettings() {
  const {rows} = await pool.query<{kind:Kind;prefix:string;separator:string;digits:number;next_number:string;include_year:boolean;approval_required:boolean;version:number}>("SELECT * FROM document_number_settings ORDER BY kind");
  return <div className="stack"><p className="notice">Number formats apply to new documents only. Sequences continue across years and never reset automatically. Used numbers are skipped. Turning approval off finalizes entries when submitted, including accounting postings; drafts still require submission. Entries already awaiting approval keep their review process.</p>
    {rows.map(row => <section className="panel" key={row.kind}><h2>{kinds[row.kind].label}</h2>
      <p>Next format: <strong>{row.prefix}{row.separator}{row.include_year ? `YYYY${row.separator}` : ""}{row.next_number.padStart(row.digits,"0")}</strong> · YYYY uses the document date.</p>
      <ActionForm key={row.version} action={saveDocumentSettings.bind(null,row.kind)}>
        <input type="hidden" name="version" value={row.version}/>
        <div className="grid-three">
          <label>Prefix<input name="prefix" defaultValue={row.prefix} pattern="[A-Za-z0-9]{1,20}" maxLength={20} required/></label>
          <label>Separator<select name="separator" defaultValue={row.separator}><option value="-">Hyphen (-)</option><option value="/">Slash (/)</option><option value="">None</option></select></label>
          <label>Minimum digits<input name="digits" type="number" min="1" max="12" defaultValue={row.digits} required/></label>
          <label>Next sequence number<input name="next_number" inputMode="numeric" pattern="[1-9][0-9]{0,15}" defaultValue={row.next_number} required/></label>
        </div>
        <label className="inline"><input type="checkbox" name="include_year" defaultChecked={row.include_year}/>Include document year</label>
        <label className="inline"><input type="checkbox" name="approval_required" defaultChecked={row.approval_required}/>Approval required (off: finalize on submission)</label>
        <button className="button primary">Save {kinds[row.kind].label} Settings</button>
      </ActionForm>
    </section>)}
  </div>;
}
