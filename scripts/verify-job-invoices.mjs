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
const { syncJobInvoice } = load('job-invoice');
const { invoicePaymentStatus, businessToday } = load('domain');
types.setTypeParser(1082, value => value);
const pool = new Pool({connectionString:process.env.DATABASE_URL});
const client = await pool.connect();
try {
  await client.query('BEGIN');
  const actor = randomUUID()+'@example.test';
  const reviewer = randomUUID()+'@example.test';
  for (const email of [actor,reviewer]) await client.query("INSERT INTO members(email,name,roles) VALUES ($1,'Invoice test',ARRAY['finance'])",[email]);
  const {rows:[party]} = await client.query("INSERT INTO parties(kind,name,terms_days) VALUES ('client','Invoice test',14) RETURNING id");
  const {rows:[job]} = await client.query("INSERT INTO entries(kind,title,creator,party_id,entry_date) VALUES ('job','Test job',$1,$2,$3) RETURNING *",[actor,party.id,businessToday()]);
  await syncJobInvoice(client,job.id,actor);
  await syncJobInvoice(client,job.id,actor);
  let invoices = (await client.query("SELECT * FROM entries WHERE job_id=$1 AND kind='invoice'",[job.id])).rows;
  assert.equal(invoices.length,1);
  const {rows:[transport]} = await client.query("INSERT INTO entries(kind,title,creator,party_id,job_id,entry_date,amount,status,approved_by,details) VALUES ('transport','Haulage',$1,$2,$3,$4,1000,'approved',$5,jsonb_build_object('billable',true)) RETURNING *",[actor,party.id,job.id,businessToday(),reviewer]);
  await client.query("INSERT INTO entries(kind,title,creator,party_id,job_id,source_id,entry_date,amount,status,approved_by) VALUES ('bill','Transport bill',$1,$2,$3,$4,$5,1000,'approved',$6)",[actor,party.id,job.id,transport.id,businessToday(),reviewer]);
  await syncJobInvoice(client,job.id,actor);
  let invoice=(await client.query('SELECT * FROM entries WHERE id=$1',[invoices[0].id])).rows[0];
  assert.equal(invoice.amount,'1000');
  assert.equal(invoice.details.invoiceLines.length,1);
  assert.equal(invoicePaymentStatus(invoice),'Pending');
  await client.query("UPDATE entries SET status='approved',approved_by=$2 WHERE id=$1",[invoice.id,reviewer]);
  invoice.status='approved';
  assert.equal(invoicePaymentStatus(invoice,'0'),'Paid');
  assert.equal(invoicePaymentStatus(invoice,'500'),'Due');
  assert.equal(invoicePaymentStatus({...invoice,due_on:'2000-01-01'},'500'),'Overdue');
  await syncJobInvoice(client,job.id,actor);
  assert.equal((await client.query("SELECT * FROM entries WHERE job_id=$1 AND kind='invoice'",[job.id])).rowCount,1);
  await client.query("INSERT INTO entries(kind,title,creator,job_id,entry_date,amount,status,approved_by) VALUES ('petty_cash','Handling',$1,$2,$3,200,'approved',$4)",[actor,job.id,businessToday(),reviewer]);
  await syncJobInvoice(client,job.id,actor);
  const extra=(await client.query("SELECT * FROM entries WHERE job_id=$1 AND kind='invoice' AND status='draft'",[job.id])).rows;
  assert.equal(extra.length,1);
  assert.equal(extra[0].amount,'200');
  console.log('Job invoices: generation, deduplication, supplementary charges and payment statuses passed.');
} finally {
  await client.query('ROLLBACK');
  client.release();
  await pool.end();
}
