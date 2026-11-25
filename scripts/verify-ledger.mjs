import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { Pool, types } from 'pg';

// Load the actual ledger modules without starting Next.js.
const require = createRequire(import.meta.url);
const modules = new Map();
function load(name) {
  if (modules.has(name)) return modules.get(name);
  const filename = new URL('../lib/' + name + '.ts', import.meta.url);
  const compiled = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const result = { exports: {} };
  new Function('require', 'module', 'exports', compiled.outputText)(
    path => path.startsWith('./') ? load(path.slice(2)) : require(path), result, result.exports,
  );
  modules.set(name, result.exports);
  return result.exports;
}
const { postEntry, reverseEntry } = load('ledger');
types.setTypeParser(1082, value => value);
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const client = await pool.connect();
try {
  await client.query('BEGIN');
  const actor = 'ledger-test-' + randomUUID() + '@example.test';
  await client.query("INSERT INTO members(email,name,roles) VALUES ($1,'Ledger test',ARRAY['finance'])", [actor]);
  const { rows: [party] } = await client.query(
    "INSERT INTO parties(kind,name,credit_limit) VALUES ('client','Ledger test',10000) RETURNING id",
  );
  async function entry(kind, amount, subtype = null, details = {}) {
    const { rows: [record] } = await client.query(
      "INSERT INTO entries(kind,title,creator,party_id,entry_date,amount,subtype,details) VALUES ($1,'Ledger regression',$2,$3,CURRENT_DATE,$4,$5,$6) RETURNING *",
      [kind,actor,party.id,amount,subtype,details],
    );
    return record;
  }
  async function approve(record, reason = '') {
    await postEntry(client, record, reason);
    // A separate approver satisfies the same database constraints as the workflow.
    await client.query("UPDATE entries SET status='approved',approved_by=$2 WHERE id=$1", [record.id, reviewer]);
  }
  const reviewer = 'review-' + actor;
  await client.query("INSERT INTO members(email,name,roles) VALUES ($1,'Reviewer',ARRAY['finance_approver'])", [reviewer]);
  const invoice = await entry('invoice', '10000');
  await approve(invoice);
  const receipt = await entry('receipt', '4000', 'Client Invoice Payment', {
    method: 'Cash', allocation: [{ target: invoice.id, amount: '4000' }],
  });
  await approve(receipt);
  const balance = async () => (await client.query("SELECT balance::text FROM open_entries WHERE id=$1", [invoice.id])).rows[0].balance;
  assert.equal(await balance(), '6000', 'Partial payment must reduce outstanding');
  await assert.rejects(reverseEntry(client, invoice), /allocated payments/);
  await reverseEntry(client, receipt);
  await client.query("UPDATE entries SET status='draft',approved_by=NULL,revision=2 WHERE id=$1", [receipt.id]);
  assert.equal(await balance(), '10000', 'Reopening must restore invoice balance');
  receipt.revision = 2;
  receipt.amount = '3000';
  receipt.details.allocation[0].amount = '3000';
  await client.query("UPDATE entries SET amount=$2,details=$3 WHERE id=$1", [receipt.id,receipt.amount,receipt.details]);
  await approve(receipt);
  assert.equal(await balance(), '7000', 'Reapproval must use the corrected amount');
  const creditInvoice = await entry('invoice', '4000');
  await assert.rejects(postEntry(client, creditInvoice, ''), /credit limit/);
  await approve(creditInvoice, 'Approved credit exception');
  const unbalanced = await entry('journal', '0', null, { lines: [
    { account: (await client.query("SELECT id FROM accounts WHERE code='1000'")).rows[0].id, debit: '100', credit: '0' },
    { account: (await client.query("SELECT id FROM accounts WHERE code='4000'")).rows[0].id, debit: '0', credit: '90' },
  ] });
  await assert.rejects(postEntry(client, unbalanced, ''), /must balance/);
  const mismatch = await client.query(
    "SELECT p.id FROM postings p JOIN posting_lines l ON l.posting_id=p.id WHERE p.entry_id=ANY($1::uuid[]) GROUP BY p.id HAVING sum(l.debit)<>sum(l.credit)",
    [[invoice.id,receipt.id,creditInvoice.id]],
  );
  assert.equal(mismatch.rowCount, 0, 'Every source and reversal journal must balance');
  const transport = await entry('transport','2500','Haulage');
  await approve(transport);
  const cost = await entry('bill','2500');
  cost.source_id = transport.id;
  await client.query("UPDATE entries SET source_id=$2 WHERE id=$1",[cost.id,transport.id]);
  await approve(cost);
  const transportPosting = await client.query(
    "SELECT a.code FROM posting_lines l JOIN accounts a ON a.id=l.account_id JOIN postings p ON p.id=l.posting_id WHERE p.entry_id=$1 AND l.debit>0",[cost.id],
  );
  assert.equal(transportPosting.rows[0].code,'5100','Linked transport must use the transport expense account');
  const duplicateCost = await entry('bill','2500');
  duplicateCost.source_id=transport.id;
  await assert.rejects(postEntry(client,duplicateCost,''),/already has an approved/);
  await assert.rejects(reverseEntry(client,transport),/linked financial document/);
  await reverseEntry(client,cost);
  await client.query("UPDATE entries SET status='draft',approved_by=NULL WHERE id=$1",[cost.id]);
  await reverseEntry(client,transport);
  console.log('PASS: transport account mapping, duplicate cost rejection and linked correction order');
  console.log('PASS: partial allocation, reopen, correction, credit override and balanced postings');
} finally {
  await client.query('ROLLBACK');
  client.release();
  await pool.end();
}
