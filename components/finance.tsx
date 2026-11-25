import Link from "next/link";
import { z } from "zod";
import { saveAccount } from "@/app/accounts-actions";
import { pool } from "@/lib/db";
import { businessToday, documentNumber, formatMoney, type Entry } from "@/lib/domain";
import { ActionForm } from "./action-form";
import { Badge, PageHeader } from "./records";
import { PartyStatement } from "./party-statement";
import { generalLedger } from "@/lib/general-ledger";

type Account = { id: string; code: string; name: string; class: string; active: boolean };
const classes = ["asset", "liability", "equity", "income", "expense"];
type Filters = Record<string, string | undefined>;

export async function Chart({ filters }: { filters: Filters }) {
  const { rows } = await pool.query<Account>("SELECT * FROM accounts ORDER BY code");
  const selected = rows.find(account => account.id === filters.edit);
  return <>
    <PageHeader title="Chart of Accounts" action={<Link className="button primary" href="/accounts/chart?edit=new">New Account</Link>} />
    {(filters.edit === "new" || selected) && <section className="panel"><h2>{selected ? "Edit account" : "New account"}</h2>
      <ActionForm action={saveAccount.bind(null, selected?.id)}>
        <div className="grid-three">
          <label>Account code<input name="code" required defaultValue={selected?.code} maxLength={30} /></label>
          <label>Account name<input name="name" required defaultValue={selected?.name} maxLength={160} /></label>
          <label>Class<select name="class" defaultValue={selected?.class ?? "asset"}>
            {classes.map(item => <option key={item}>{item}</option>)}
          </select></label>
        </div>
        <label className="inline"><input type="checkbox" name="active" defaultChecked={selected?.active ?? true} /> Active</label>
        <div className="actions"><button className="button primary">Save Account</button><Link className="button" href="/accounts/chart">Close</Link></div>
      </ActionForm>
    </section>}
    <div className="table-wrap"><table><thead><tr><th>Code</th><th>Name</th><th>Class</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <td><Link href={`/accounts/ledger?account=${row.id}`}>{row.code}</Link></td><td>{row.name}</td>
        <td>{row.class}</td><td>{row.active ? "Active" : "Inactive"}</td><td><Link href={`/accounts/chart?edit=${row.id}`}>Edit</Link></td>
      </tr>)}</tbody></table></div>
  </>;
}

function dates(filters: Filters) {
  const today = businessToday();
  const from = z.iso.date().safeParse(filters.from).success ? filters.from! : today.slice(0, 4) + "-01-01";
  const to = z.iso.date().safeParse(filters.to).success ? filters.to! : today;
  return { from, to };
}

export async function Ledger({ filters }: { filters: Filters }) {
  const { from, to } = dates(filters);
  const accounts = await pool.query<Account>("SELECT * FROM accounts ORDER BY code");
  const account = accounts.rows.find(row => row.id === filters.account);
  const invalidDates = from > to;
  const result = invalidDates ? null : await generalLedger(pool,from,to,account?.id ?? null,Number(filters.page || 1));
  const rows = result?.rows ?? [];
  const pageLink = (page:number) => `/accounts/ledger?${new URLSearchParams({account:account?.id ?? "",from,to,page:String(page)})}`;
  return <>
    <PageHeader title="General Ledger" action={<Link className="button primary" href="/records/journal/new">New Journal</Link>} />
    <form className="filters">
      <label>Account<select name="account" defaultValue={account?.id ?? ""}><option value="">All accounts</option>
        {accounts.rows.map(item => <option value={item.id} key={item.id}>{item.code} · {item.name}</option>)}</select></label>
      <label>From<input type="date" name="from" defaultValue={from} /></label>
      <label>To<input type="date" name="to" defaultValue={to} /></label><button className="button">Filter</button>
    </form>
    {invalidDates && <p className="panel" role="alert">The start date must be on or before the end date.</p>}
    {result && <section className="panel">
      {account && <p>Opening balance: {formatMoney(result.opening)} · Closing balance: {formatMoney(result.closing)}</p>}
      <p>Period debits: {formatMoney(result.debit)} · Period credits: {formatMoney(result.credit)} · {result.count} posting lines</p>
      <p className="hint">Balances are debit less credit for each account. Positive balances are debit balances; negative balances are credit balances. Totals include every page.</p>
    </section>}
    <div className="table-wrap"><table><thead><tr><th>Posting date</th><th>Source</th><th>Account</th><th className="money">Debit</th><th className="money">Credit</th><th className="money">Account balance</th></tr></thead>
      <tbody>{rows.length ? rows.map(row => <tr key={row.posting_id + row.line_no}>
        <td>{row.posted_on}</td><td>{row.kind === "payroll" ? documentNumber(row) : <Link href={`/records/${row.kind}/${row.id}`}>{documentNumber(row)}</Link>}
          <small>{row.reversal_of ? "Reversal · " : ""}{row.kind === "payroll" ? "Payroll summary" : row.title}</small></td>
        <td>{row.code} · {row.name}</td><td className="money">{formatMoney(row.debit)}</td><td className="money">{formatMoney(row.credit)}</td>
        <td className="money">{formatMoney(row.balance)}</td>
      </tr>) : <tr><td className="empty" colSpan={6}>No postings in this period.</td></tr>}</tbody></table></div>
    {result && <nav className="actions" aria-label="Ledger pages">
      {result.page > 1 && <Link className="button" href={pageLink(result.page-1)}>Previous</Link>}
      <span>Page {result.page} of {result.pages}</span>
      {result.page < result.pages && <Link className="button" href={pageLink(result.page+1)}>Next</Link>}
    </nav>}
  </>;
}

export async function FinancialReports({ filters }: { filters: Filters }) {
  const view = filters.view === "profit" || filters.view === "balance" ? filters.view : "trial";
  const titles = { trial: "Trial Balance", profit: "Profit & Loss", balance: "Balance Sheet" };
  const { from, to } = dates(filters);
  const { rows } = await pool.query<Account & { debit: string; credit: string; net: string }>(
    `SELECT a.id,a.code,a.name,a.class,
      coalesce(sum(l.debit) FILTER (WHERE p.id IS NOT NULL),0)::text AS debit,
      coalesce(sum(l.credit) FILTER (WHERE p.id IS NOT NULL),0)::text AS credit,
      coalesce(sum(l.debit-l.credit) FILTER (WHERE p.id IS NOT NULL),0)::text AS net
      FROM accounts a LEFT JOIN posting_lines l ON l.account_id=a.id
      LEFT JOIN postings p ON p.id=l.posting_id AND p.posted_on <= $1 AND ($2::date IS NULL OR p.posted_on >= $2)
      GROUP BY a.id ORDER BY a.code`, [to, view === "profit" ? from : null],
  );
  const sum = (type: string) => rows.filter(row => row.class === type).reduce((total, row) => total + BigInt(row.net), 0n);
  const earnings = -sum("income") - sum("expense");
  const allowed = view === "profit" ? ["income","expense"] : view === "balance" ? ["asset","liability","equity"] : classes;
  const shown = rows.filter(row => allowed.includes(row.class));
  const debit = shown.reduce((total, row) => total + (BigInt(row.net) > 0n ? BigInt(row.net) : 0n), 0n);
  const credit = shown.reduce((total, row) => total + (BigInt(row.net) < 0n ? -BigInt(row.net) : 0n), 0n);
  return <>
    <PageHeader eyebrow="Financial Reports" title={titles[view]} />
    <nav className="tabs" aria-label="Financial reports">{Object.entries(titles).map(([key,title]) =>
      <Link href={`/accounts/reports?view=${key}`} key={key} aria-current={key === view ? "page" : undefined}>{title}</Link>,
    )}</nav>
    <form className="filters">
      <input type="hidden" name="view" value={view} />
      {view === "profit" && <label>From<input type="date" name="from" defaultValue={from} /></label>}
      <label>{view === "profit" ? "To" : "As of"}<input type="date" name="to" defaultValue={to} /></label>
      <button className="button">Run Report</button>
    </form>
    <div className="table-wrap"><table><thead><tr><th>Account</th><th>Class</th>
      {view === "trial" ? <><th className="money">Debit balance</th><th className="money">Credit balance</th></> : <th className="money">Balance</th>}
    </tr></thead><tbody>{shown.map(row => {
      const net = BigInt(row.net);
      return <tr key={row.id}><td><Link href={`/accounts/ledger?account=${row.id}&from=${view === "profit" ? from : "1900-01-01"}&to=${to}`}>{row.code} · {row.name}</Link></td>
        <td>{row.class}</td>{view === "trial" ? <>
          <td className="money">{formatMoney(net > 0n ? net : 0n)}</td><td className="money">{formatMoney(net < 0n ? -net : 0n)}</td>
        </> : <td className="money">{formatMoney(["liability","equity","income"].includes(row.class) ? -net : net)}</td>}
      </tr>;
    })}
    {view === "trial" && <tr><th colSpan={2}>Total</th><th className="money">{formatMoney(debit)}</th><th className="money">{formatMoney(credit)}</th></tr>}
    {view === "profit" && <tr><th colSpan={2}>Net profit or loss</th><th className="money">{formatMoney(earnings)}</th></tr>}
    {view === "balance" && <>
      <tr><td>Accumulated earnings</td><td>equity</td><td className="money">{formatMoney(earnings)}</td></tr>
      <tr><th colSpan={2}>Total assets</th><th className="money">{formatMoney(sum("asset"))}</th></tr>
      <tr><th colSpan={2}>Total liabilities and equity</th><th className="money">{formatMoney(-sum("liability") - sum("equity") + earnings)}</th></tr>
    </>}
    </tbody></table></div>
  </>;
}

export async function OpenItems({ filters, payable }: { filters: Filters; payable: boolean }) {
  const kind = payable ? "bill" : "invoice";
  const title = payable ? "Payables" : "Receivables";
  const base = payable ? "/accounts/payables" : "/accounts/receivables";
  const view = filters.view === "aging" || filters.view === "statement" ? filters.view : "open";
  const { from, to } = dates(filters);
  const party = z.uuid().safeParse(filters.party).success ? filters.party : "";
  const today = businessToday();
  const { rows } = await pool.query<Entry & { name: string; balance: string; overdue: number }>(
    `SELECT e.*,p.name,o.balance::text,($3::date - e.due_on) AS overdue
       FROM open_entries o JOIN entries e ON e.id=o.id JOIN parties p ON p.id=e.party_id
      WHERE e.kind=$1 AND ($2='' OR e.party_id::text=$2) AND ($4 OR o.balance>0)
      ORDER BY p.name,e.due_on,e.serial`, [kind, party, today, view === "statement"],
  );
  const parties = await pool.query<{ id: string; name: string }>("SELECT id,name FROM parties WHERE kind=$1 ORDER BY name", [payable ? "supplier" : "client"]);
  const totals = new Map<string, {name:string;buckets:bigint[]}>();
  for (const row of rows) {
    const key = row.party_id!;
    const group = totals.get(key) ?? {name:row.name,buckets:[0n, 0n, 0n, 0n]};
    const index = row.overdue <= 0 ? 0 : row.overdue <= 30 ? 1 : row.overdue <= 60 ? 2 : 3;
    group.buckets[index] += BigInt(row.balance);
    totals.set(key, group);
  }
  return <>
    <PageHeader title={title} action={<>
      <Link className="button" href={`/records/${kind}`}>{payable ? "Supplier Bills" : "Client Invoices"}</Link>
      <Link className="button primary" href={`/records/${kind}/new`}>New {payable ? "Bill" : "Invoice"}</Link>
    </>} />
    <nav className="tabs" aria-label={title}>{[["open","Open Items"],["aging","Aging"],["statement","Statements"]].map(([key,label]) =>
      <Link href={`${base}?view=${key}&party=${party ?? ""}`} key={key} aria-current={key === view ? "page" : undefined}>{label}</Link>,
    )}</nav>
    <form className="filters"><input type="hidden" name="view" value={view} /><label>{payable ? "Supplier" : "Client"}
      <select name="party" defaultValue={party}><option value="">All</option>{parties.rows.map(item =>
        <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      {view === "statement" && <><label>From<input type="date" name="from" defaultValue={from} /></label><label>To<input type="date" name="to" defaultValue={to} /></label></>}
      <button className="button">Filter</button>
      {view === "open" && <Link className="button" href={`/records/${payable ? "voucher" : "receipt"}/new`}>{payable ? "Allocate Payment" : "Allocate Receipt"}</Link>}
    </form>
    {view === "statement" ? <PartyStatement party={party || ""} payable={payable} from={from} to={to} /> : <div className="table-wrap">{view === "aging" ? <table>
      <thead><tr><th>{payable ? "Supplier" : "Client"}</th><th className="money">Current</th><th className="money">1–30 days</th>
        <th className="money">31–60 days</th><th className="money">61+ days</th><th className="money">Total</th></tr></thead>
      <tbody>{totals.size ? Array.from(totals, ([id, {name,buckets}]) => <tr key={id}>
        <td>{name}</td>{buckets.map((value, index) => <td key={index} className="money">{formatMoney(value)}</td>)}
        <td className="money">{formatMoney(buckets.reduce((a,b) => a+b, 0n))}</td>
      </tr>) : <tr><td className="empty" colSpan={6}>No outstanding items.</td></tr>}</tbody>
    </table> : <table>
      <thead><tr><th>Reference</th><th>{payable ? "Supplier" : "Client"}</th><th>Due date</th><th>Status</th>
        <th className="money">Original</th><th className="money">Settled</th><th className="money">Outstanding</th></tr></thead>
      <tbody>{rows.length ? rows.map(row => <tr key={row.id}>
        <td><Link href={`/records/${kind}/${row.id}`}>{documentNumber(row)}</Link></td><td>{row.name}</td><td>{row.due_on}</td>
        <td><Badge value={row.balance === "0" ? "Paid" : row.overdue > 0 ? "Overdue" : "Open"} /> {row.payment_hold && <Badge value="On hold" />}</td>
        <td className="money">{formatMoney(row.amount)}</td><td className="money">{formatMoney(BigInt(row.amount)-BigInt(row.balance))}</td>
        <td className="money">{formatMoney(row.balance)}</td>
      </tr>) : <tr><td className="empty" colSpan={7}>No documents to display.</td></tr>}</tbody>
    </table>}</div>}
  </>;
}

export async function Advances() {
  const { rows } = await pool.query<Entry & { full_name: string; balance: string }>(
    `SELECT e.*,emp.full_name,(e.amount-coalesce(v.settled,0))::text AS balance
      FROM entries e JOIN employees emp ON emp.id=e.employee_id LEFT JOIN LATERAL (
        SELECT sum(amount) AS settled FROM entries a
          WHERE a.source_id=e.id AND a.status='approved' AND (a.kind='settlement' OR a.subtype='Staff Advance Refund')
      ) v ON true WHERE e.kind='voucher' AND e.subtype='Staff Advance / IOU' AND e.status='approved'
      ORDER BY emp.full_name,e.due_on`,
  );
  return <><PageHeader title="Staff IOUs & Advances" action={<>
    <Link className="button" href="/records/settlement">Settlements</Link>
    <Link className="button primary" href="/records/settlement/new">New Settlement</Link>
  </>} />
    <div className="table-wrap"><table><thead><tr><th>Reference</th><th>Employee</th><th>Due date</th><th>Status</th>
      <th className="money">Advanced</th><th className="money">Outstanding</th></tr></thead>
      <tbody>{rows.length ? rows.map(item => <tr key={item.id}>
        <td><Link href={`/records/voucher/${item.id}`}>{documentNumber(item)}</Link><small>{item.title}</small></td>
        <td>{item.full_name}</td><td>{item.due_on}</td><td><Badge value={item.balance === "0" ? "Settled" : item.due_on && item.due_on < businessToday() ? "Overdue" : "Open"} /></td>
        <td className="money">{formatMoney(item.amount)}</td><td className="money">{formatMoney(item.balance)}</td>
      </tr>) : <tr><td className="empty" colSpan={6}>No approved staff advances.</td></tr>}</tbody></table></div>
  </>;
}
