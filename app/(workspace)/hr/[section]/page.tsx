import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { addPayComponent, importAttendance, saveAttendance, saveEmployee } from "@/app/hr-actions";
import { ActionForm } from "@/components/action-form";
import { PrintButton } from "@/components/print-button";
import { Badge, PageHeader, RecordsTable, type EntryRow } from "@/components/records";
import { has, requireMember, type Member } from "@/lib/auth";
import { pool } from "@/lib/db";
import { amountInput, businessToday, formatMoney, type Entry } from "@/lib/domain";
import type { PayComponent, PayRow } from "@/lib/payroll";

type Employee = { id: string; employee_no: string; full_name: string; email: string | null; department: string; title: string;
  started_on: string; ended_on: string | null; leave_allowance: string; base_pay: string };
const states = ["present","absent","leave","holiday"];

async function EmployeeRegister({ member, edit }: { member: Member; edit?: string }) {
  const salaryAllowed = has(member, "payroll", "payroll_approver");
  const { rows } = await pool.query<Employee>("SELECT * FROM employees ORDER BY employee_no");
  const selected = rows.find(row => row.id === edit);
  return <><PageHeader title="Employees" action={<Link href="/hr/employees?edit=new" className="button primary">New Employee</Link>} />
    {(edit === "new" || selected) && <section className="panel"><h2>{selected ? "Edit employee" : "New employee"}</h2>
      <ActionForm action={saveEmployee.bind(null, selected?.id)}>
        <div className="grid-two">
          <label>Employee number<input name="employee_no" defaultValue={selected?.employee_no} required /></label>
          <label>Full name<input name="full_name" defaultValue={selected?.full_name} required /></label>
          <label>Login email<input name="email" type="email" defaultValue={selected?.email ?? ""} /></label>
          <label>Department<input name="department" defaultValue={selected?.department} /></label>
          <label>Job title<input name="title" defaultValue={selected?.title} /></label>
          <label>Start date<input name="started_on" type="date" defaultValue={selected?.started_on ?? businessToday()} required /></label>
          <label>End date<input name="ended_on" type="date" defaultValue={selected?.ended_on ?? ""} /></label>
          <label>Annual leave allowance (days)<input name="leave_allowance" type="number" min={0} max={366} defaultValue={Number(selected?.leave_allowance ?? 0)} required /></label>
          {salaryAllowed && <label>Default monthly base pay<input name="base_pay" inputMode="decimal" defaultValue={amountInput(selected?.base_pay ?? "0")} /></label>}
        </div>
        <div className="actions"><button className="button primary">Save Employee</button><Link href="/hr/employees" className="button">Close</Link></div>
      </ActionForm></section>}
    <div className="table-wrap"><table><thead><tr><th>Employee no.</th><th>Name</th><th>Department</th><th>Title</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>{rows.length ? rows.map(employee => <tr key={employee.id}>
        <td>{employee.employee_no}</td><td>{employee.full_name}<small>{employee.email}</small></td>
        <td>{employee.department || "—"}</td><td>{employee.title || "—"}</td>
        <td><Badge value={employee.ended_on && employee.ended_on < businessToday() ? "Ended" : "Active"} /></td>
        <td><Link href={`/hr/employees?edit=${employee.id}`}>Edit</Link></td>
      </tr>) : <tr><td colSpan={6} className="empty">No employee records yet.</td></tr>}</tbody>
    </table></div>
  </>;
}

async function Attendance({ member, own, date }: { member: Member; own: boolean; date?: string }) {
  const month = z.iso.date().safeParse(date + "-01");
  const selected = month.success ? month.data : businessToday().slice(0, 7) + "-01";
  const [people, records] = await Promise.all([
    own ? null : pool.query<Employee>("SELECT employee_no,full_name FROM employees ORDER BY employee_no"),
    pool.query<{ full_name: string; employee_no: string; work_date: string; state: string; worked_minutes: number }>(
      `SELECT e.full_name,e.employee_no,a.work_date,a.state,a.worked_minutes FROM attendance a JOIN employees e ON e.id=a.employee_id
         WHERE ($1::text IS NULL OR e.email=$1) AND a.work_date >= $2 AND a.work_date < $2::date+interval '1 month'
         ORDER BY a.work_date DESC,e.employee_no`, [own ? member.email : null, selected],
    ),
  ]);
  return <><PageHeader title={own ? "My Attendance" : "Attendance & CSV Import"} />
    {!own && <div className="grid-two">
      <section className="panel"><h2>Enter attendance</h2><ActionForm action={saveAttendance}>
        <label>Employee<select name="employee_no" required><option value="">Select…</option>
          {people?.rows.map(employee => <option key={employee.employee_no} value={employee.employee_no}>{employee.full_name} · {employee.employee_no}</option>)}
        </select></label>
        <div className="grid-two"><label>Date<input name="work_date" type="date" defaultValue={businessToday()} required /></label>
          <label>Status<select name="state">{states.map(state => <option key={state}>{state}</option>)}</select></label></div>
        <label>Minutes worked<input name="worked_minutes" type="number" min={0} max={1440} defaultValue={0} required /></label>
        <button className="button primary">Save Attendance</button>
      </ActionForm></section>
      <section className="panel"><h2>Import attendance</h2><ActionForm action={importAttendance}>
        <label>CSV file<input type="file" name="csv_file" accept=".csv,text/csv" /></label>
        <label>Or paste CSV<textarea name="csv" rows={3} placeholder="employee_no,work_date,state,worked_minutes" /></label>
        <div className="actions"><button className="button" name="intent" value="preview">Preview</button>
          <button className="button primary" name="intent" value="import">Import</button></div>
      </ActionForm></section>
    </div>}
    <form className="filters"><label>Month<input type="month" name="month" defaultValue={selected.slice(0,7)} /></label><button className="button">Filter</button></form>
    <div className="table-wrap"><table><thead><tr><th>Date</th><th>Employee</th><th>Status</th><th>Minutes worked</th></tr></thead>
      <tbody>{records.rows.length ? records.rows.map(row => <tr key={row.work_date + row.employee_no}>
        <td>{row.work_date}</td><td>{row.full_name}</td><td><Badge value={row.state} /></td><td>{row.worked_minutes}</td>
      </tr>) : <tr><td colSpan={4} className="empty">No attendance recorded for this month.</td></tr>}</tbody>
    </table></div>
  </>;
}

async function Payslips({ member, print }: { member: Member; print?: string }) {
  const { rows } = await pool.query<PayRow & Pick<Entry,"serial" | "id" | "entry_date" | "revision">>(
    `SELECT r.*,e.id,e.serial,e.entry_date,e.revision FROM payroll_rows r JOIN entries e ON e.id=r.entry_id AND e.revision=r.revision
       JOIN employees p ON p.id=r.employee_id WHERE e.status='approved' AND p.email=$1 ORDER BY e.entry_date DESC`,
    [member.email],
  );
  if (print) {
    const data = rows.find(row => row.id === print);
    if (!data) notFound();
    const gross = BigInt(data.base) + BigInt(data.earnings);
    return <><PageHeader title={`Payslip · ${data.entry_date.slice(0,7)}`} description={process.env.AGENCY_NAME ?? "ClearanceDesk"} action={<PrintButton />} />
      <section className="panel"><h2>{data.employee_name}</h2><dl className="detail-list">
        <div><dt>Base pay</dt><dd>{formatMoney(data.base)}</dd></div>
        {data.items.map(item => <div key={item.component}><dt>{item.name}</dt><dd>{formatMoney(item.amount)}</dd></div>)}
        <div><dt>Gross pay</dt><dd>{formatMoney(gross)}</dd></div>
        <div><dt>Net pay</dt><dd>{formatMoney(gross-BigInt(data.deductions)-BigInt(data.statutory))}</dd></div>
      </dl></section></>;
  }
  return <><PageHeader title="My Payslips" /><div className="table-wrap"><table><thead><tr><th>Pay period</th><th className="money">Gross pay</th>
    <th className="money">Net pay</th><th>Document</th></tr></thead><tbody>{rows.length ? rows.map(row => {
      const gross = BigInt(row.base) + BigInt(row.earnings);
      return <tr key={row.id}><td>{row.entry_date.slice(0,7)}</td><td className="money">{formatMoney(gross)}</td>
        <td className="money">{formatMoney(gross-BigInt(row.deductions)-BigInt(row.statutory))}</td>
        <td><Link href={`/hr/payslips?print=${row.id}`}>View Payslip</Link></td></tr>;
    }) : <tr><td colSpan={4} className="empty">No approved payslips.</td></tr>}</tbody></table></div></>;
}

export default async function HR({ params, searchParams }: {
  params: Promise<{ section: string }>;
  searchParams: Promise<{ edit?: string; month?: string; print?: string }>;
}) {
  const [{ section }, query, member] = await Promise.all([params, searchParams, requireMember()]);
  if (section === "profile") {
    const { rows: [employee] } = await pool.query<Employee & { used: string }>(
      `SELECT p.*,coalesce(sum((e.details->>'leave_days')::int),0)::text AS used
        FROM employees p LEFT JOIN entries e ON e.employee_id=p.id AND e.kind='leave' AND e.subtype='Annual' AND e.status='approved'
          AND extract(year FROM e.entry_date)=extract(year FROM $2::date)
        WHERE p.email=$1 GROUP BY p.id`, [member.email,businessToday()],
    );
    return <><PageHeader title="My Profile" /><section className="panel">
      {employee ? <dl className="detail-list">
        <div><dt>Name</dt><dd>{employee.full_name}</dd></div><div><dt>Employee number</dt><dd>{employee.employee_no}</dd></div>
        <div><dt>Department</dt><dd>{employee.department || "—"}</dd></div><div><dt>Title</dt><dd>{employee.title || "—"}</dd></div>
        <div><dt>Started</dt><dd>{employee.started_on}</dd></div>
        <div><dt>Annual leave balance</dt><dd>{Number(employee.leave_allowance)-Number(employee.used)} days</dd></div>
      </dl> : <p className="muted">Ask HR to link your agency login to an employee record.</p>}
    </section></>;
  }
  if (section === "my-attendance") return <Attendance member={member} own date={query.month} />;
  if (section === "payslips") return <Payslips member={member} print={query.print} />;
  if (section === "pay-settings") {
    if (!has(member, "payroll", "payroll_approver")) notFound();
    const { rows } = await pool.query<PayComponent>("SELECT * FROM pay_components ORDER BY kind,name");
    return <><PageHeader title="Leave & Pay Settings" description="Set leave allowances on employee profiles and define payroll components here." />
      <section className="panel"><h2>New pay component</h2><ActionForm action={addPayComponent}>
        <div className="grid-two"><label>Name<input name="name" required /></label><label>Type<select name="kind">
          <option value="earning">Earning</option><option value="deduction">Deduction</option><option value="statutory">Statutory deduction</option>
        </select></label></div>
        <div><button className="button primary">Add Component</button></div>
      </ActionForm></section>
      <div className="table-wrap"><table><thead><tr><th>Name</th><th>Type</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}><td>{row.name}</td><td>{row.kind}</td></tr>)}</tbody></table></div></>;
  }
  if (!has(member, "hr", "hr_approver")) notFound();
  if (section === "employees") return <EmployeeRegister member={member} edit={query.edit} />;
  if (section === "attendance") return <Attendance member={member} own={false} date={query.month} />;
  if (section === "leave") {
    const { rows } = await pool.query<EntryRow>(
      "SELECT e.*,p.full_name AS employee_name FROM entries e JOIN employees p ON p.id=e.employee_id WHERE e.kind='leave' ORDER BY e.entry_date DESC",
    );
    return <><PageHeader title="Leave Register" /><RecordsTable rows={rows} /></>;
  }
  notFound();
}
