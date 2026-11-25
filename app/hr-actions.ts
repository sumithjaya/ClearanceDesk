"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormState } from "./actions";
import { has, requireMember } from "@/lib/auth";
import { readCsv } from "@/lib/csv";
import { pool, transaction } from "@/lib/db";
import { parseAmount } from "@/lib/domain";

export async function saveEmployee(id: string | undefined, _: FormState, form: FormData): Promise<FormState> {
  const member = await requireMember("hr", "hr_approver");
  const salaryAllowed = has(member, "payroll", "payroll_approver");
  const values = z.object({
    full_name: z.string().trim().min(1).max(160), employee_no: z.string().trim().min(1).max(30),
    email: z.union([z.email(), z.literal("")]), department: z.string().trim().max(100),
    title: z.string().trim().max(100), started_on: z.iso.date(),
    ended_on: z.union([z.iso.date(), z.literal("")]),
    leave_allowance: z.coerce.number().int().min(0).max(366),
  }).safeParse(Object.fromEntries(form));
  if (!values.success || (id && !z.uuid().safeParse(id).success)) return { error: "Check the employee details." };
  const data = values.data;
  if (data.ended_on && data.ended_on < data.started_on) return { error: "The end date must follow the start date." };
  try {
    await transaction(async client => {
      const email = data.email.toLowerCase() || null;
      if (email && !(await client.query("SELECT email FROM members WHERE email=$1", [email])).rowCount) {
        throw new Error("Create the agency login before linking it to this employee.");
      }
      const pay = salaryAllowed ? parseAmount(String(form.get("base_pay") || "0")) : null;
      const args = [data.employee_no,data.full_name,email,data.department,data.title,data.started_on,data.ended_on || null,data.leave_allowance,pay];
      if (id) {
        await client.query(`UPDATE employees SET employee_no=$1,full_name=$2,email=$3,department=$4,title=$5,started_on=$6,
          ended_on=$7,leave_allowance=$8,base_pay=coalesce($9,base_pay) WHERE id=$10`, [...args,id]);
      } else {
        await client.query(`INSERT INTO employees(employee_no,full_name,email,department,title,started_on,ended_on,leave_allowance,base_pay)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,coalesce($9,0))`, args);
      }
      await client.query("INSERT INTO audit_events(actor,action,reason) VALUES ($1,$2,$3)", [member.email, id ? "Updated employee" : "Created employee", data.employee_no]);
    });
  } catch (error) {
    if (error instanceof Error && !("code" in error)) return { error: error.message };
    return { error: "Could not save the employee. The employee number and login email must be unique." };
  }
  revalidatePath("/", "layout");
  return { success: "Employee saved." };
}

const attendanceRow = z.object({
  employee_no: z.string().trim().min(1), work_date: z.iso.date(),
  state: z.enum(["present","absent","leave","holiday"]), worked_minutes: z.coerce.number().int().min(0).max(1440),
});

export async function saveAttendance(_: FormState, form: FormData): Promise<FormState> {
  const member = await requireMember("hr", "hr_approver");
  const values = attendanceRow.safeParse(Object.fromEntries(form));
  if (!values.success) return { error: "Check the attendance details." };
  const row = values.data;
  const updated = await pool.query(
    `WITH changed AS (
      INSERT INTO attendance(employee_id,work_date,state,worked_minutes)
      SELECT id,$2,$3,$4 FROM employees WHERE employee_no=$1 AND started_on <= $2 AND (ended_on IS NULL OR ended_on >= $2)
      ON CONFLICT(employee_id,work_date) DO UPDATE SET state=excluded.state,worked_minutes=excluded.worked_minutes
      RETURNING employee_id)
     INSERT INTO audit_events(actor,action,reason) SELECT $5,'Recorded attendance',$1 || ' / ' || $2::text FROM changed`,
    [row.employee_no,row.work_date,row.state,row.worked_minutes,member.email],
  );
  if (!updated.rowCount) return { error: "The employee was unavailable on that date." };
  revalidatePath("/hr", "layout");
  return { success: "Attendance saved." };
}

export async function importAttendance(_: FormState, form: FormData): Promise<FormState> {
  const member = await requireMember("hr", "hr_approver");
  try {
    const file = form.get("csv_file");
    const text = (file instanceof File && file.size) ? await file.text() : String(form.get("csv") || "");
    const [header, ...rows] = readCsv(text);
    if (header?.join(",").toLowerCase() !== "employee_no,work_date,state,worked_minutes" || !rows.length) {
      return { error: "Use employee_no,work_date,state,worked_minutes as the CSV header and include at least one row." };
    }
    const dryRun = form.get("intent") !== "import";
    const messages: string[] = [];
    const seen = new Set<string>();
    const parsed: (z.infer<typeof attendanceRow> & { line: number })[] = [];
    for (const [index, line] of rows.entries()) {
      const values = attendanceRow.safeParse({ employee_no: line[0], work_date: line[1], state: line[2], worked_minutes: line[3] });
      if (!values.success || line.length !== 4) {
        messages.push(`Row ${index + 2}: invalid attendance values.`);
      } else {
        const key = values.data.employee_no + ":" + values.data.work_date;
        if (seen.has(key)) messages.push(`Row ${index + 2}: repeated employee and date.`);
        else parsed.push({ ...values.data, line: index + 2 });
        seen.add(key);
      }
    }
    return await transaction(async client => {
      const existing = await client.query<{ line: number; employee_id: string | null; duplicate: boolean }>(
        `SELECT r.line,e.id AS employee_id,a.employee_id IS NOT NULL AS duplicate
           FROM jsonb_to_recordset($1::jsonb) AS r(line int,employee_no text,work_date date)
           LEFT JOIN employees e ON e.employee_no=r.employee_no AND e.started_on<=r.work_date AND (e.ended_on IS NULL OR e.ended_on>=r.work_date)
           LEFT JOIN attendance a ON a.employee_id=e.id AND a.work_date=r.work_date`, [JSON.stringify(parsed)],
      );
      for (const row of existing.rows) {
        if (!row.employee_id) messages.push(`Row ${row.line}: employee unavailable on this date.`);
        else if (row.duplicate) messages.push(`Row ${row.line}: attendance already exists.`);
      }
      if (messages.length) return { error: messages.slice(0, 8).join(" ") + (messages.length > 8 ? ` Plus ${messages.length - 8} more.` : "") };
      if (dryRun) return { success: `Preview complete. ${parsed.length} valid rows ready to import.` };
      const added = await client.query(
        `INSERT INTO attendance(employee_id,work_date,state,worked_minutes)
         SELECT e.id,r.work_date,r.state,r.worked_minutes
           FROM jsonb_to_recordset($1::jsonb) AS r(employee_no text,work_date date,state text,worked_minutes int)
           JOIN employees e ON e.employee_no=r.employee_no
         ON CONFLICT DO NOTHING`, [JSON.stringify(parsed)],
      );
      if (added.rowCount !== parsed.length) throw new Error("Attendance changed after preview. Preview the file again.");
      await client.query("INSERT INTO audit_events(actor,action,reason) VALUES ($1,'Imported attendance',$2)", [member.email, `${added.rowCount} rows`]);
      revalidatePath("/hr", "layout");
      return { success: `Imported ${added.rowCount} records.` };
    });
  } catch (error) {
    if (error instanceof Error && !("code" in error)) return { error: error.message };
    console.error("Attendance import failed", error);
    return { error: "Could not import attendance." };
  }
}

export async function addPayComponent(_: FormState, form: FormData): Promise<FormState> {
  const member = await requireMember("payroll", "payroll_approver");
  const values = z.object({
    name: z.string().trim().min(1).max(80), kind: z.enum(["earning","deduction","statutory"]),
  }).safeParse(Object.fromEntries(form));
  if (!values.success) return { error: "Choose a name and type." };
  const { name,kind } = values.data;
  const result = await pool.query(
    `WITH inserted AS (INSERT INTO pay_components(name,kind) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING name)
     INSERT INTO audit_events(actor,action,reason) SELECT $3,'Created pay component',name FROM inserted`,
    [name,kind,member.email],
  );
  if (!result.rowCount) return { error: "This pay component already exists." };
  revalidatePath("/", "layout");
  return { success: "Pay component added." };
}
