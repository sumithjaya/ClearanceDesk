import Link from "next/link";
import { saveRecord } from "@/app/actions";
import { ActionForm } from "./action-form";
import { pool } from "@/lib/db";
import { amountInput, formatMoney, type Entry } from "@/lib/domain";
import type { PayComponent, PayRow } from "@/lib/payroll";

export async function PayrollEditor({ month, entry }: { month: string; entry?: Entry }) {
  const [employees, active, saved] = await Promise.all([
    pool.query<{ id: string; full_name: string; employee_no: string; base_pay: string }>(
      "SELECT id,full_name,employee_no,base_pay FROM employees WHERE started_on<$1::date+interval '1 month' AND (ended_on IS NULL OR ended_on>=$1) ORDER BY employee_no",
      [month],
    ),
    pool.query<PayComponent>("SELECT * FROM pay_components WHERE active ORDER BY kind,name"),
    entry ? pool.query<PayRow>("SELECT * FROM payroll_rows WHERE entry_id=$1 AND revision=$2", [entry.id,entry.revision]) : null,
  ]);
  return <>
    {!entry && <form className="filters"><label>Payroll period<input type="month" name="month" defaultValue={month.slice(0,7)} required /></label>
      <button className="button">Load Staff</button></form>}
    <section className="panel"><ActionForm action={saveRecord.bind(null, "payroll", entry?.id)}>
      <input type="hidden" name="version" value={entry?.version ?? ""} />
      <input type="hidden" name="entry_date" value={month} />
      <div className="grid-two"><label>Description<input name="title" defaultValue={entry?.title || `Payroll · ${month.slice(0,7)}`} required /></label>
        <label>Payroll month<input readOnly value={month.slice(0,7)} /></label></div>
      <div className="table-wrap"><table><thead><tr><th>Include</th><th>Employee</th><th>Base pay</th>{active.rows.map(component =>
        <th key={component.id}>{component.name}</th>)}</tr></thead><tbody>
        {employees.rows.length ? employees.rows.map(employee => {
          const row = saved?.rows.find(pay => pay.employee_id === employee.id);
          return <tr key={employee.id}>
            <td><input type="checkbox" name="include" value={employee.id} aria-label={`Include ${employee.full_name}`} defaultChecked={entry ? !!row : true} /></td>
            <td>{employee.full_name}<small>{employee.employee_no}</small></td>
            <td><input name={`base:${employee.id}`} defaultValue={amountInput(row?.base ?? employee.base_pay)} inputMode="decimal" aria-label={`${employee.full_name} base pay`} /></td>
            {active.rows.map(component => <td key={component.id}><input name={`pay:${employee.id}:${component.id}`}
              defaultValue={amountInput(row?.items.find(item => item.component === component.id)?.amount ?? "0")}
              aria-label={`${employee.full_name} ${component.name}`} inputMode="decimal" /></td>)}
          </tr>;
        }) : <tr><td colSpan={3+active.rows.length} className="empty">No employees for this month.</td></tr>}
      </tbody></table></div>
      <label>Notes<textarea name="notes" rows={3} defaultValue={entry?.notes} /></label>
      <div className="actions"><button className="button primary">Save Draft</button><Link href="/hr/pay-settings">Pay Components</Link></div>
    </ActionForm></section>
  </>;
}

export async function PayrollSummary({ entry }: { entry: Entry }) {
  const { rows } = await pool.query<PayRow>(
    "SELECT * FROM payroll_rows WHERE entry_id=$1 AND revision=$2 ORDER BY employee_name", [entry.id,entry.revision],
  );
  return <section className="section"><div className="section-head"><h2>Payroll details</h2></div>
    <div className="table-wrap"><table><thead><tr><th>Employee</th><th className="money">Gross</th><th className="money">Other deductions</th>
      <th className="money">Statutory</th><th className="money">Net pay</th></tr></thead>
      <tbody>{rows.map(row => {
        const gross = BigInt(row.base) + BigInt(row.earnings);
        return <tr key={row.employee_id}><td>{row.employee_name}</td><td className="money">{formatMoney(gross)}</td>
          <td className="money">{formatMoney(row.deductions)}</td><td className="money">{formatMoney(row.statutory)}</td>
          <td className="money">{formatMoney(gross - BigInt(row.deductions) - BigInt(row.statutory))}</td></tr>;
      })}</tbody></table></div>
  </section>;
}
