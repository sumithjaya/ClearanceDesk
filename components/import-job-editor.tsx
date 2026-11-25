"use client";
import { useState } from "react";
import Link from "next/link";
import { saveRecord } from "@/app/actions";
import { ActionForm } from "./action-form";
import { CustomsCsvImport } from "./customs-csv-import";
import { PartyCreateLinks } from "./party-create-links";
import type { EditorData } from "./entry-editor";
import {
  customsHeaderSections,
  customsItemFields,
  customsTables,
  emptyCustomsItem,
  emptyImportDeclaration,
  type CustomsField,
  type CustomsRow,
  type CustomsTable,
} from "@/lib/customs-fields";
import {
  BriefcaseBusiness,
  Check,
  Coins,
  FileText,
  LucideIcon,
  MessageSquareText,
  Package,
  RotateCcw,
  Save,
  Ship,
  Truck,
  UsersRound,
} from "lucide-react";

function Fields({
  fields,
  values,
  change,
}: {
  fields: CustomsField[];
  values: CustomsRow;
  change: (key: string, value: string) => void;
}) {
  return (
    <div className="grid-three">
      {fields.map((field) => (
        <label key={field.key}>
          {field.label}
          {field.required && <span className="required-mark"> *</span>}
          <input
            type={field.type === "date" ? "date" : "text"}
            inputMode={
              ["decimal", "integer"].includes(field.type)
                ? "decimal"
                : undefined
            }
            value={values[field.key] || ""}
            maxLength={2000}
            onChange={(event) => change(field.key, event.target.value)}
          />
        </label>
      ))}
    </div>
  );
}
function Rows({
  table,
  rows,
  change,
}: {
  table: CustomsTable;
  rows: CustomsRow[];
  change: (rows: CustomsRow[]) => void;
}) {
  const config = customsTables[table];
  return (
    <details className="customs-details">
      <summary>
        {config.title} ({rows.length})
      </summary>
      {rows.map((row, index) => (
        <section className="customs-row" key={index}>
          <Fields
            fields={config.fields}
            values={row}
            change={(key, value) =>
              change(
                rows.map((old, i) =>
                  i === index ? { ...old, [key]: value } : old,
                ),
              )
            }
          />
          <button
            type="button"
            className="button"
            onClick={() => change(rows.filter((_, i) => i !== index))}
          >
            Remove row {index + 1}
          </button>
        </section>
      ))}
      <button
        type="button"
        className="button"
        disabled={rows.length >= 100}
        onClick={() => change([...rows, {}])}
      >
        + Add {config.title.toLowerCase()} row
      </button>
    </details>
  );
}
export function ImportJobEditor({
  initial,
  parties,
  canManageParties = false,
}: {
  initial: EditorData;
  parties: { id: string; label: string }[];
  canManageParties?: boolean;
}) {
  const jobTabs = [
    {
      title: "Job Information",
      icon: BriefcaseBusiness,
    },
    {
      title: "Cargo & Invoice",
      icon: Package,
    },
    {
      title: "Documents",
      icon: FileText,
    },
    {
      title: "Charges & Costing",
      icon: Coins,
    },
    {
      title: "Approvals & Notes",
      icon: MessageSquareText,
    },
  ];

  function SectionHeader({
    title,
    description,
    icon: Icon,
    badge,
    action,
  }: {
    title: string;
    description?: string;
    icon: LucideIcon;
    badge?: string;
    action?: React.ReactNode;
  }) {
    return (
      <div className="job-section-header">
        <div className="job-section-heading">
          <span className="job-section-icon">
            <Icon size={20} strokeWidth={1.9} />
          </span>

          <div className="job-section-heading-text">
            <h2>{title}</h2>
            {description && <p>{description}</p>}
          </div>
        </div>

        <div className="job-section-header-actions">
          {badge && <span className="job-section-badge">{badge}</span>}
          {action}
        </div>
      </div>
    );
  }

  const sectionIcons: Record<string, LucideIcon> = {
    Declaration: FileText,
    "Importer, overseas supplier and declarant": UsersRound,
    "Countries and transport": Truck,
  };
  const [data, setData] = useState(
    initial.importDeclaration || emptyImportDeclaration(),
  );
  const [active, setActive] = useState("Job Information");
  const [title, setTitle] = useState(initial.title || "");
  const [party, setParty] = useState(initial.party || "");
  const [importReset, setImportReset] = useState(0);
  const header = (key: string, value: string) =>
    setData((old) => ({ ...old, header: { ...old.header, [key]: value } }));
  const tabs = [
    "Job Information",
    "Cargo & Invoice",
    "Documents",
    "Charges & Costing",
    "Approvals & Notes",
  ];
  const totals = data.items.reduce(
    (sum, item) => sum + (Number(item.fields.invoiceFob) || 0),
    0,
  );
  return (
    <ActionForm
      action={saveRecord.bind(null, "job", initial.id)}
      className="stack import-job-form"
      onInvalid={() => setActive("Job Information")}
      onReset={() => {
        setData(initial.importDeclaration || emptyImportDeclaration());
        setTitle(initial.title || "");
        setParty(initial.party || "");
        setActive("Job Information");
        setImportReset((value) => value + 1);
      }}
    >
      <input type="hidden" name="version" value={initial.version || ""} />
      <input type="hidden" name="subtype" value="Import" />
      <input
        type="hidden"
        name="import_declaration"
        value={JSON.stringify(data)}
      />
      <div className="actions job-toolbar">
        <span>Sri Lanka · Import clearance</span>
        <button className="button" name="intent" value="draft">
          Save as Draft
        </button>
        <button type="reset" className="button">
          Reset
        </button>
        <button className="button primary" name="intent" value="create">
          {initial.id ? "Save Completed Job" : "Create Job"}
        </button>
      </div>
      <div className="actions job-toolbar">
  <div className="job-toolbar-context">
    <Ship size={17} />
    <span>Sri Lanka · Import clearance</span>
  </div>

  <div className="job-toolbar-actions">
    <button className="button" name="intent" value="draft">
      <Save size={16} />
      Save as Draft
    </button>

    <button type="reset" className="button">
      <RotateCcw size={16} />
      Reset
    </button>

    <button
      className="button primary"
      name="intent"
      value="create"
    >
      <Check size={17} />
      {initial.id ? "Save Completed Job" : "Create Job"}
    </button>
  </div>
</div>
      <div className="import-job-layout">
        <div className="import-job-content">
          <nav className="tabs" aria-label="Job entry sections">
            {tabs.map((tab) => (
              <button
                type="button"
                className="button"
                key={tab}
                aria-pressed={active === tab}
                onClick={() => setActive(tab)}
              >
                {tab}
              </button>
            ))}
          </nav>
          <div hidden={active !== tabs[0]} className="stack">
            {canManageParties && <PartyCreateLinks supplier={false} />}
            <section className="panel">
              <h2>Job Details</h2>
              <div className="grid-three">
                <label>
                  Job description
                  <input
                    name="title"
                    required
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    maxLength={160}
                  />
                </label>
                <label>
                  Job date
                  <input
                    name="entry_date"
                    type="date"
                    required
                    defaultValue={initial.date}
                  />
                </label>
                <label>
                  Customer
                  <select
                    name="party_id"
                    value={party}
                    onChange={(event) => setParty(event.target.value)}
                  >
                    <option value="">Select customer…</option>
                    {parties.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Shipment reference
                  <input name="shipment" defaultValue={initial.shipment} />
                </label>
                <label>
                  CusDec reference
                  <input name="customs" defaultValue={initial.customs} />
                </label>
              </div>
            </section>
            {customsHeaderSections.slice(0, 3).map((section) => (
              <details
                key={section.title}
                className="panel customs-details"
                open
              >
                <summary>{section.title}</summary>
                <Fields
                  fields={section.fields}
                  values={data.header}
                  change={header}
                />
              </details>
            ))}
          </div>
          <div hidden={active !== tabs[1]} className="stack">
            <section className="panel">
              <h2>Cargo & Invoice</h2>
              <Fields
                fields={customsHeaderSections[3].fields}
                values={data.header}
                change={header}
              />
              <Rows
                table="values"
                rows={data.values}
                change={(values) => setData((old) => ({ ...old, values }))}
              />
            </section>
            <section className="panel">
              <div className="section-head">
                <h2>Goods items ({data.items.length})</h2>
                <button
                  type="button"
                  className="button"
                  disabled={data.items.length >= 500}
                  onClick={() =>
                    setData((old) => ({
                      ...old,
                      items: [...old.items, emptyCustomsItem()],
                    }))
                  }
                >
                  + Add Item
                </button>
              </div>
              <CustomsCsvImport
                key={importReset}
                existingCount={data.items.length}
                onAppend={(items) =>
                  setData((old) => ({
                    ...old,
                    items: [...old.items, ...items],
                  }))
                }
              />
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>HS Code</th>
                      <th>Goods</th>
                      <th>Quantity</th>
                      <th>Unit</th>
                      <th>FOB value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((item, index) => (
                      <tr key={index}>
                        <td>{index + 1}</td>
                        <td>{item.fields.hsCode || "—"}</td>
                        <td>{item.fields.description || "New item"}</td>
                        <td>{item.fields.quantity || "—"}</td>
                        <td>{item.fields.unit || "—"}</td>
                        <td>{item.fields.invoiceFob || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.items.map((item, index) => (
                <details className="customs-details" key={index} open>
                  <summary>
                    Item {index + 1} ·{" "}
                    {item.fields.description || "Enter goods details"}
                  </summary>
                  <Fields
                    fields={customsItemFields}
                    values={item.fields}
                    change={(key, value) =>
                      setData((old) => ({
                        ...old,
                        items: old.items.map((row, i) =>
                          i === index
                            ? {
                                ...row,
                                fields: { ...row.fields, [key]: value },
                              }
                            : row,
                        ),
                      }))
                    }
                  />
                  {(Object.keys(customsTables) as CustomsTable[]).map(
                    (table) => (
                      <Rows
                        key={table}
                        table={table}
                        rows={item[table]}
                        change={(rows) =>
                          setData((old) => ({
                            ...old,
                            items: old.items.map((row, i) =>
                              i === index ? { ...row, [table]: rows } : row,
                            ),
                          }))
                        }
                      />
                    ),
                  )}
                  <button
                    type="button"
                    className="button danger"
                    onClick={() =>
                      setData((old) => ({
                        ...old,
                        items: old.items.filter((_, i) => i !== index),
                      }))
                    }
                  >
                    Remove item {index + 1}
                  </button>
                </details>
              ))}
            </section>
          </div>
          <section hidden={active !== tabs[2]} className="panel">
            <h2>Documents</h2>
            <p>
              Record commercial invoice, packing list, B/L or AWB, delivery
              order, origin certificate, proxy, permits and other supporting
              references.
            </p>
            <Rows
              table="documents"
              rows={data.documents}
              change={(documents) => setData((old) => ({ ...old, documents }))}
            />
            {initial.id ? (
              <Link
                className="button"
                href={`/records/job/${initial.id}?tab=attachments`}
              >
                Manage attached files
              </Link>
            ) : (
              <p className="hint">
                Save the draft to attach PDF, PNG or JPEG files to this job.
              </p>
            )}
          </section>
          <section hidden={active !== tabs[3]} className="panel">
            <h2>Charges & Costing</h2>
            <p>
              Enter customs valuation components and assessed item taxes in
              Cargo & Invoice. Agency costs and receipts are recorded as linked
              vouchers, transport expenses and receipts after saving the job.
            </p>
            <p className="hint">
              Customs assessment figures are entered manually. No live tariff
              calculation or submission to ASYCUDA is performed.
            </p>
          </section>
          <section hidden={active !== tabs[4]} className="panel">
            <h2>Approvals & Notes</h2>
            <label>
              Internal job notes
              <textarea name="notes" defaultValue={initial.notes} rows={5} />
            </label>
            <Rows
              table="extra"
              rows={data.extra}
              change={(extra) => setData((old) => ({ ...old, extra }))}
            />
            <p className="hint">
              Saved jobs remain drafts until submitted for separate approval.
              Required fields marked * and item totals are checked before
              submission.
            </p>
          </section>
        </div>
        <aside className="job-summary stack">
          <section className="panel">
            <h2>Job Summary</h2>
            <dl className="detail-list">
              <div>
                <dt>Customer</dt>
                <dd>
                  {parties.find((item) => item.id === party)?.label ||
                    "Not selected"}
                </dd>
              </div>
              <div>
                <dt>Direction</dt>
                <dd>Import · Sri Lanka</dd>
              </div>
              <div>
                <dt>Vessel / flight</dt>
                <dd>{data.header.vessel || "—"}</dd>
              </div>
              <div>
                <dt>Goods items</dt>
                <dd>{data.items.length}</dd>
              </div>
              <div>
                <dt>Declared FOB</dt>
                <dd>
                  {data.header.currency || "Currency"}{" "}
                  {data.header.invoiceFob || "0"}
                </dd>
              </div>
              <div>
                <dt>Item FOB total</dt>
                <dd>
                  {totals.toLocaleString(undefined, {
                    maximumFractionDigits: 6,
                  })}
                </dd>
              </div>
            </dl>
          </section>
          <section className="panel">
            <h2>Workflow & Status</h2>
            <p>Draft → Submitted → Approved → Cleared</p>
            <p className="hint">
              Clearance progress is tracked separately from internal approval.
            </p>
          </section>
          <section className="panel">
            <h2>Quick Actions</h2>
            <div className="stack">
              <button
                type="button"
                className="button"
                onClick={() => setActive(tabs[1])}
              >
                Edit cargo items
              </button>
              <button
                type="button"
                className="button"
                onClick={() => setActive(tabs[2])}
              >
                Document references
              </button>
              <button
                type="button"
                className="button"
                onClick={() => setActive(tabs[4])}
              >
                Add notes
              </button>
            </div>
          </section>
        </aside>
      </div>
    </ActionForm>
  );
}
