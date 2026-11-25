"use client";



import { useState } from "react";

import Link from "next/link";

import { ActionForm } from "./action-form";

import { saveRecord } from "@/app/actions";

import { supportsAdditionalCost, advanceAllocations, partyAdvanceSources, documentTypes, paymentMethods, type Kind } from "@/lib/domain";
import { PartyCreateLinks } from "./party-create-links";
import { ExpenseAmount } from "./expense-amount";

import { ImportJobEditor } from "./import-job-editor";

import type { ImportDeclaration } from "@/lib/customs-fields";



type Option = { id: string; label: string; party?: string; kind?: string; subtype?:string };

export type EditorData = {

  invoiceLines?: { description: string; amount: string; source?: string }[];

  importDeclaration?:ImportDeclaration;

  id?: string; version?: number;

  title?: string; subtype?: string; employee?: string; party?: string; job?: string; source?: string;

  date: string; due?: string; amount?: string; additionalCost?: string; notes?: string; shipment?: string; customs?: string;

  route?: string; billable?: boolean; method?: string; reference?: string; leaveEnd?: string;

  lines: { account: string; debit: string; credit: string }[];

  allocations: { target: string; amount: string }[];

};



function Select({ name, options, initial, blank = "Select…", onChange }: {

  name: string; options: Option[]; initial?: string; blank?: string; onChange?: (value: string) => void;

}) {

  return <select name={name} defaultValue={initial ?? ""} onChange={event => onChange?.(event.target.value)}>

    <option value="">{blank}</option>

    {options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}

  </select>;

}



export function EntryEditor({ kind, initial, jobs, parties, employees, sources, accounts, open, currency, canManageParties = false }: {

  kind: Kind; initial: EditorData; jobs: Option[]; parties: Option[]; employees: Option[];

  sources: Option[]; accounts: Option[]; open: Option[]; currency: string; canManageParties?: boolean;

}) {

  const [chargeCount, setChargeCount] = useState(Math.max(1, initial.invoiceLines?.filter(line => !line.source).length ?? 0));

  const [subtype, setSubtype] = useState(initial.subtype ?? "");

  const [party, setParty] = useState(initial.party ?? "");

  const [lineCount, setLineCount] = useState(Math.max(2, initial.lines.length));

  const [allocCount, setAllocCount] = useState(Math.max(1, initial.allocations.length));

  const types = (documentTypes as Partial<Record<Kind, string[]>>)[kind];

  const payable = kind === "bill" || ["Supplier Bill Payment", "Supplier Advance", "Supplier Refund", "Supplier Advance Allocation"].includes(subtype);

  const receivable = kind === "job" || kind === "invoice" || ["Client Invoice Payment", "Client Advance", "Client Refund", "Client Advance Allocation"].includes(subtype);

  const partyOptions = parties.filter(item => (!payable || item.kind === "supplier") && (!receivable || item.kind === "client"));

  const linkedWork = ["receipt", "voucher", "invoice", "bill", "transport", "petty_cash", "settlement"].includes(kind);

  const isPayment = kind === "receipt" || kind === "voucher";

  const useEmployee = kind === "settlement" || ["Staff Reimbursement", "Staff Advance / IOU", "Staff Advance Refund"].includes(subtype);

  const advanceAllocation = advanceAllocations.includes(subtype);

  const useAllocation = advanceAllocation || ["Client Invoice Payment", "Supplier Bill Payment"].includes(subtype);

  if(kind === "job")return <ImportJobEditor initial={initial} parties={parties.filter(item=>item.kind === "client")} canManageParties={canManageParties}/>;

  return <section className="panel">

    <ActionForm action={saveRecord.bind(null, kind, initial.id)}>

      <input type="hidden" name="version" value={initial.version ?? ""} />

      {linkedWork && !useEmployee && canManageParties && <PartyCreateLinks client={!payable} supplier={!receivable}/>}
      <div className="grid-two">

        <label>Description<input name="title" required maxLength={160} defaultValue={initial.title} /></label>

        <label>{kind === "leave" ? "Start date" : "Date"}<input name="entry_date" type="date" required defaultValue={initial.date} /></label>

        {types && <label>Type

          <Select name="subtype" options={types.map(value => ({ id: value, label: value }))} initial={initial.subtype} onChange={setSubtype} />

        </label>}

        {linkedWork && !useEmployee && <label>{payable ? "Supplier" : receivable ? "Client" : "Client or supplier"}

          <Select key={payable ? "supplier" : receivable ? "client" : "all"} name="party_id" options={partyOptions}

            initial={initial.party} onChange={setParty} />

        </label>}

        {linkedWork && <>

          <label>Job

            {initial.id || initial.job

              ? <><input readOnly value={jobs.find(item => item.id === initial.job)?.label ?? "No linked job"} />

                <input type="hidden" name="job_id" value={initial.job ?? ""} /></>

              : <Select name="job_id" options={jobs} blank="No linked job" />}

          </label>

          {supportsAdditionalCost(kind,subtype) ? <ExpenseAmount currency={currency} base={initial.amount} additional={initial.additionalCost}/> : <label>Amount ({currency})<input name="amount" inputMode="decimal" placeholder="0.00" defaultValue={initial.amount}/></label>}

        </>}

        {isPayment && !advanceAllocation && <>

          <label>Payment method<Select name="method" options={paymentMethods.map(value => ({ id: value, label: value }))} initial={initial.method} /></label>

          <label>Payment reference<input name="reference" defaultValue={initial.reference} /></label>

        </>}

        {subtype === "Staff Advance / IOU" &&

          <label>Settlement due date<input type="date" name="due_on" defaultValue={initial.due} /></label>}

        {useEmployee && <label>Employee<Select name="employee_id" options={employees} initial={initial.employee} /></label>}

        {(kind === "settlement" || subtype === "Staff Advance Refund") && <label>Staff advance

          <Select name="source_id" options={sources.filter(item=>item.subtype === "Staff Advance / IOU")} initial={initial.source} />

        </label>}

        {partyAdvanceSources[subtype] && <label>Original advance

          <Select key={party+subtype} name="source_id" options={sources.filter(item=>item.subtype === partyAdvanceSources[subtype] && item.party === party)} initial={initial.source} />

        </label>}

        {(kind === "bill" || kind === "petty_cash" || (kind === "voucher" && subtype === "Direct Job Expense")) &&

          <label>Transport expense (optional)

            <Select name="source_id" options={sources.filter(item=>item.kind === "transport")} initial={initial.source} blank="No linked transport expense" />

          </label>}

        {kind === "transport" && <>

          <label>Route or driver reference<input name="route" defaultValue={initial.route} /></label>

          <label className="inline"><input name="billable" type="checkbox" defaultChecked={initial.billable} /> Chargeable to client</label>

        </>}

        {kind === "leave" && <label>End date<input name="leave_end" type="date" defaultValue={initial.leaveEnd} /></label>}

      </div>

      {kind === "invoice" && <section className="stack"><h2>Charges and expenses</h2>

        <p className="hint">Approved job expenses are included automatically. Add service fees and other client charges below. Itemized lines determine the invoice total.</p>

        {initial.invoiceLines?.filter(line => line.source).map(line => <p key={line.source}>{line.description} · {line.amount} {currency}</p>)}

        {Array.from({length: chargeCount}, (_, index) => <div className="grid-two" key={index}>

          <label>Charge description<input name="charge_description" maxLength={500} defaultValue={initial.invoiceLines?.filter(line => !line.source)[index]?.description} /></label>

          <label>Charge amount ({currency})<input name="charge_amount" inputMode="decimal" defaultValue={initial.invoiceLines?.filter(line => !line.source)[index]?.amount} /></label>

        </div>)}

        <button type="button" className="button" onClick={() => setChargeCount(value => value + 1)}>Add charge</button>

      </section>}

      {useAllocation && <section className="stack">

        <h2>{advanceAllocation ? "Apply advance" : "Allocate payment"}</h2>

        {advanceAllocation && <p className="hint">Apply money already received or paid. This entry reduces the advance and the selected outstanding documents without a new cash or bank movement.</p>}

        {Array.from({ length: allocCount }, (_, index) => <div className="grid-two" key={index}>

          <label>Open {receivable ? "invoice" : "bill"}

            <Select key={party + subtype} name="allocation_target"

              options={open.filter(item => item.party === party && item.kind === (receivable ? "invoice" : "bill"))}

              initial={initial.allocations[index]?.target} />

          </label>

          <label>Allocated amount<input name="allocation_amount" inputMode="decimal" defaultValue={initial.allocations[index]?.amount} /></label>

        </div>)}

        <button className="button" type="button" onClick={() => setAllocCount(value => value + 1)}>Add allocation</button>

      </section>}

      {kind === "journal" && <section className="stack">

        <h2>Journal lines</h2>

        {Array.from({ length: lineCount }, (_, index) => <div className="grid-three" key={index}>

          <label>Account<Select name="line_account" options={accounts} initial={initial.lines[index]?.account} /></label>

          <label>Debit<input name="line_debit" inputMode="decimal" defaultValue={initial.lines[index]?.debit} /></label>

          <label>Credit<input name="line_credit" inputMode="decimal" defaultValue={initial.lines[index]?.credit} /></label>

        </div>)}

        <button className="button" type="button" onClick={() => setLineCount(value => value + 1)}>Add journal line</button>

      </section>}

      <label>Notes<textarea name="notes" rows={4} maxLength={4000} defaultValue={initial.notes} /></label>

      <div className="actions"><button className="button primary">Save Draft</button>

        <Link className="button" href={initial.id ? `/records/${kind}/${initial.id}` : `/records/${kind}`}>Cancel</Link>

      </div>

    </ActionForm>

  </section>;

}

