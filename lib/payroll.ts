import type { PoolClient } from "pg";
import { z } from "zod";
import { parseAmount, type JournalLine } from "./domain";

export type PayComponent = { id: string; name: string; kind: "earning" | "deduction" | "statutory"; active: boolean };
export type PayRow = { employee_id: string; employee_name: string; base: string; earnings: string; deductions: string; statutory: string;
  items: { component: string; name: string; kind: PayComponent["kind"]; amount: string }[] };

export async function savePayroll(client: PoolClient, entryId: string, revision: number, month: string, form: FormData) {
  const employees = (await client.query<{ id: string; full_name: string; base_pay: string }>(
    "SELECT id,full_name,base_pay FROM employees WHERE started_on < $1::date + interval '1 month' AND (ended_on IS NULL OR ended_on >= $1) ORDER BY employee_no",
    [month],
  )).rows;
  const components = (await client.query<PayComponent>("SELECT * FROM pay_components WHERE active ORDER BY name")).rows;
  const selected = z.array(z.uuid()).parse(form.getAll("include"));
  const allowed = new Set(employees.map(employee => employee.id));
  if (selected.some(id => !allowed.has(id))) throw new Error("Choose employees employed during the payroll period.");
  await client.query("DELETE FROM payroll_rows WHERE entry_id=$1 AND revision=$2", [entryId, revision]);
  let grossTotal = 0n;
  let deductionsTotal = 0n;
  for (const employee of employees.filter(person => selected.includes(person.id))) {
    const base = BigInt(parseAmount(String(form.get(`base:${employee.id}`) || "0")));
    const totals = { earning: 0n, deduction: 0n, statutory: 0n };
    const items: PayRow["items"] = [];
    for (const component of components) {
      const amount = BigInt(parseAmount(String(form.get(`pay:${employee.id}:${component.id}`) || "0")));
      if (amount > 0n) {
        totals[component.kind] += amount;
        items.push({ component: component.id, name: component.name, kind: component.kind, amount: amount.toString() });
      }
    }
    const gross = base + totals.earning;
    const deducted = totals.deduction + totals.statutory;
    if (gross < deducted) throw new Error(`Deductions exceed gross pay for ${employee.full_name}.`);
    grossTotal += gross;
    deductionsTotal += deducted;
    await client.query(
      "INSERT INTO payroll_rows(entry_id,employee_id,employee_name,base,earnings,deductions,statutory,items,revision) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [entryId, employee.id, employee.full_name, base.toString(), totals.earning.toString(),
        totals.deduction.toString(), totals.statutory.toString(), JSON.stringify(items), revision],
    );
  }
  const { rows: accounts } = await client.query<{ id: string; code: string }>(
    "SELECT id,code FROM accounts WHERE code IN ('5300','2200','2210')",
  );
  const account = (code: string) => {
    const id = accounts.find(item => item.code === code)?.id;
    if (!id) throw new Error("Payroll accounts are missing from the chart of accounts.");
    return id;
  };
  const net = grossTotal - deductionsTotal;
  const lines: JournalLine[] = grossTotal === 0n ? [] : [
    { account: account("5300"), debit: grossTotal.toString(), credit: "0" },
    ...(net ? [{ account: account("2200"), debit: "0", credit: net.toString() }] : []),
    ...(deductionsTotal ? [{ account: account("2210"), debit: "0", credit: deductionsTotal.toString() }] : []),
  ];
  await client.query("UPDATE entries SET amount=$2,details=jsonb_build_object('lines',$3::jsonb) WHERE id=$1",
    [entryId, grossTotal.toString(), JSON.stringify(lines)]);
}
