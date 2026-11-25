import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { Pool } from 'pg';

const require=createRequire(import.meta.url);
const schema='workflow_test_'+randomUUID().replaceAll('-','');
const setup=new Pool({connectionString:process.env.DATABASE_URL});
const original=process.env.DATABASE_URL;
const url=new URL(original);
url.searchParams.set('options','-c search_path='+schema);
process.env.DATABASE_URL=url.href;
const modules=new Map();
function load(name) {
 if(modules.has(name))return modules.get(name);
 if(name==='auth') {
   // Session acquisition is tested through HTTP; these tests supply authenticated members.
   const source=readFileSync(new URL('../lib/auth.ts',import.meta.url),'utf8');
   const has=source.match(/export function has\([\s\S]*?\n}/)[0];
   const result={exports:{}};
   const compiled=ts.transpileModule(has,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
   new Function('exports',compiled)(result.exports);
   return result.exports;
 }
 const compiled=ts.transpileModule(readFileSync(new URL('../lib/'+name+'.ts',import.meta.url),'utf8'),{
   compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
 }).outputText;
 const result={exports:{}};
 new Function('require','module','exports',compiled)(p=>p.startsWith('./')?load(p.slice(2)):require(p),result,result.exports);
 modules.set(name,result.exports);
 return result.exports;
}
let appPool;
try {
 await setup.query('CREATE SCHEMA '+schema);
 const connection=await setup.connect();
 try {
   await connection.query('SET search_path TO '+schema);
   for(const file of readdirSync(new URL('../db/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())
     await connection.query(readFileSync(new URL('../db/'+file,import.meta.url),'utf8'));
 } finally {connection.release();}
 const {pool}=load('db');appPool=pool;
 const {saveEntry,transitionEntry}=load('entries');
 const creator={email:'creator@example.test',name:'Creator',roles:['staff','finance','approver','finance_approver']};
 const reviewer={email:'reviewer@example.test',name:'Reviewer',roles:['staff','finance','approver','finance_approver','admin']};
 for(const person of [creator,reviewer])await pool.query('INSERT INTO members(email,name,roles) VALUES ($1,$2,$3)',[person.email,person.name,person.roles]);
 const {rows:[party]}=await pool.query("INSERT INTO parties(kind,name,credit_limit) VALUES ('client','Workflow client',1000000) RETURNING id");
 const form=values=>{const data=new FormData();for(const [key,value] of Object.entries(values))data.set(key,String(value));return data;};
 const get=async id=>(await pool.query('SELECT * FROM entries WHERE id=$1',[id])).rows[0];
 const act=async (person,id,action,reason='')=>transitionEntry(person,id,(await get(id)).version,action,reason);
 const {emptyImportDeclaration,emptyCustomsItem,customsHeaderSections,customsItemFields}=load('customs-fields');
 const declaration=emptyImportDeclaration();
 const fill=fields=>Object.fromEntries(fields.filter(f=>f.required).map(f=>[f.key,f.type==='date'?'2026-11-17':['decimal','integer'].includes(f.type)?'1':'TEST']));
 declaration.header={...fill(customsHeaderSections.flatMap(s=>s.fields)),destinationCountry:'LK',currency:'USD'};
 const item=emptyCustomsItem();item.fields={...fill(customsItemFields),hsCode:'52081100',origin:'CN'};declaration.items=[item];
 const {parseImportDeclaration,validateImportDeclaration}=load('customs');
 assert.doesNotThrow(()=>parseImportDeclaration(JSON.stringify(emptyImportDeclaration())));
 assert.throws(()=>validateImportDeclaration(emptyImportDeclaration()),/enter/);
 assert.throws(()=>parseImportDeclaration('{broken'),/Invalid/);
 assert.doesNotThrow(()=>validateImportDeclaration(declaration));
 const mismatch=structuredClone(declaration);mismatch.items[0].fields.invoiceFob='2';assert.throws(()=>validateImportDeclaration(mismatch),/FOB/);
 const badWeight=structuredClone(declaration);badWeight.items[0].fields.netMass='2';assert.throws(()=>validateImportDeclaration(badWeight),/net mass/);
 const job=await saveEntry('job' ,creator,form({title:'Import',subtype:'Import',party_id:party.id,entry_date:'2026-11-17',import_declaration:JSON.stringify(declaration)}));
 assert.deepEqual((await get(job)).details.importDeclaration,declaration);
 const receipt=await saveEntry('receipt',creator,form({title:'Client advance',subtype:'Client Advance',party_id:party.id,job_id:job,amount:'100.00',method:'Cash',entry_date:'2026-11-17'}));
 await assert.rejects(act(creator,receipt,'submit'),/job must be approved/);
 await act(creator,job,'submit');
 await assert.rejects(act(creator,job,'approve'),/different person/);
 await act(reviewer,job,'approve');
 await act(creator,receipt,'submit');
 await assert.rejects(act(creator,receipt,'approve'),/different person/);
 const version=(await get(receipt)).version;
 const approvals=await Promise.allSettled([
   transitionEntry(reviewer,receipt,version,'approve',''),
   transitionEntry(reviewer,receipt,version,'approve',''),
 ]);
 assert.equal(approvals.filter(result=>result.status==='fulfilled').length,1);
 assert.equal((await pool.query('SELECT count(*)::int AS total FROM postings WHERE entry_id=$1',[receipt])).rows[0].total,1);
 await act(reviewer,receipt,'reopen','Correct amount');
 assert.equal((await get(receipt)).status,'draft');
 assert.equal((await pool.query('SELECT count(*)::int AS total FROM postings WHERE entry_id=$1 AND reversal_of IS NOT NULL',[receipt])).rows[0].total,1);
 const draft=await get(receipt);
 await saveEntry('receipt',creator,form({version:draft.version,title:'Corrected advance',subtype:'Client Advance',party_id:party.id,job_id:job,amount:'80.00',method:'Cash',entry_date:'2026-11-17'}),receipt);
 await act(creator,receipt,'submit');
 await act(reviewer,receipt,'approve');
 const {rows:[cash]}=await pool.query("SELECT sum(l.debit-l.credit)::text AS balance FROM posting_lines l JOIN accounts a ON a.id=l.account_id JOIN postings p ON p.id=l.posting_id WHERE p.entry_id=$1 AND a.code='1000'",[receipt]);
 assert.equal(cash.balance,'8000');
 await assert.rejects(saveEntry('receipt',creator,form({version:(await get(receipt)).version}),receipt),/cannot edit/);
 await assert.rejects(saveEntry('invoice',{...creator,roles:['staff']},form({title:'Unauthorized'})),/permission/);
 creator.roles.push('payroll','hr');
 reviewer.roles.push('payroll_approver','hr_approver');
 const {rows:[employee]}=await pool.query(
   "INSERT INTO employees(email,employee_no,full_name,started_on,base_pay,leave_allowance) VALUES ($1,'TEST-01','Payroll employee','2026-01-01',100000,5) RETURNING id",[creator.email]);
 const {rows:[component]}=await pool.query("SELECT id FROM pay_components WHERE kind='statutory' LIMIT 1");
 const payForm=version=>form({
   title:'Monthly payroll',entry_date:'2026-11-01',version:version || '',
   include:employee.id,['base:'+employee.id]:'1000.00',
   ['pay:'+employee.id+':'+component.id]:'100.00',
 });
 const payroll=await saveEntry('payroll',creator,payForm());
 await act(creator,payroll,'submit');
 await act(reviewer,payroll,'approve');
 const {rows:[pay]}=await pool.query('SELECT * FROM payroll_rows WHERE entry_id=$1 AND revision=1',[payroll]);
 assert.equal(pay.base,'100000');
 assert.equal(pay.statutory,'10000');
 const payable=async()=>(await pool.query(
   "SELECT sum(l.credit-l.debit)::text AS amount FROM posting_lines l JOIN accounts a ON a.id=l.account_id JOIN postings p ON p.id=l.posting_id WHERE p.entry_id=$1 AND a.code='2200'",[payroll])).rows[0].amount;
 assert.equal(await payable(),'90000');
 await act(reviewer,payroll,'reopen','Correct base pay');
 assert.equal(await payable(),'0');
 const corrected=payForm((await get(payroll)).version);
 corrected.set('base:'+employee.id,'1100.00');
 await saveEntry('payroll',creator,corrected,payroll);
 await act(creator,payroll,'submit');
 await act(reviewer,payroll,'approve');
 assert.equal(await payable(),'100000');
 const revisions=await pool.query('SELECT revision,base FROM payroll_rows WHERE entry_id=$1 ORDER BY revision',[payroll]);
 assert.deepEqual(revisions.rows,[{revision:1,base:'100000'},{revision:2,base:'110000'}]);
 const leave=await saveEntry('leave',creator,form({title:'Annual leave',subtype:'Annual',entry_date:'2026-11-18',leave_end:'2026-11-20'}));
 await act(creator,leave,'submit');
 await act(reviewer,leave,'approve');
 const overlap=await saveEntry('leave',creator,form({title:'Overlap',subtype:'Annual',entry_date:'2026-11-19',leave_end:'2026-11-21'}));
 await act(creator,overlap,'submit');
 await assert.rejects(act(reviewer,overlap,'approve'),/already has approved leave/);
 const excess=await saveEntry('leave',creator,form({title:'Excess',subtype:'Annual',entry_date:'2026-11-23',leave_end:'2026-11-25'}));
 await act(creator,excess,'submit');
 await assert.rejects(act(reviewer,excess,'approve'),/annual leave balance/);
 for (const supplier of [false,true]) {
   const partyKind=supplier?'supplier':'client';
   const {rows:[advanceParty]}=await pool.query("INSERT INTO parties(kind,name,credit_limit) VALUES ($1,'Advance workflow',1000000) RETURNING id",[partyKind]);
   const paymentKind=supplier?'voucher':'receipt';
   const prefix=supplier?'Supplier':'Client';
   const base={title:'Advance workflow',party_id:advanceParty.id,entry_date:'2026-11-17',amount:'100'};
   const approve=async id=>{await act(creator,id,'submit');await act(reviewer,id,'approve');};
   const advance=await saveEntry(paymentKind,creator,form({...base,subtype:prefix+' Advance',method:'Cash'}));
   await approve(advance);
   const target=await saveEntry(supplier?'bill':'invoice',creator,form(base));await approve(target);
   const allocation=await saveEntry(paymentKind,creator,form({...base,amount:'60',subtype:prefix+' Advance Allocation',source_id:advance,allocation_target:target,allocation_amount:'60'}));
   await approve(allocation);
   const outstanding=async()=>(await pool.query('SELECT balance::text FROM open_entries WHERE id=$1',[target])).rows[0].balance;
   assert.equal(await outstanding(),'4000');
   assert.equal((await pool.query("SELECT count(*)::int AS n FROM postings p JOIN posting_lines l ON l.posting_id=p.id JOIN accounts a ON a.id=l.account_id WHERE p.entry_id=$1 AND a.code IN ('1000','1010')",[allocation])).rows[0].n,0);
   await assert.rejects(act(reviewer,advance,'reopen','Correct advance'),/linked settlements/);
   const refund=await saveEntry(supplier?'receipt':'voucher',creator,form({...base,amount:'50',subtype:prefix+' Refund',source_id:advance,method:'Cash'}));
   await act(creator,refund,'submit');await assert.rejects(act(reviewer,refund,'approve'),/remaining advance balance/);
   await act(reviewer,allocation,'reopen','Correct allocation');assert.equal(await outstanding(),'10000');
   await act(reviewer,refund,'approve');
   const correctedAllocation=await get(allocation);
   await saveEntry(paymentKind,creator,form({...base,amount:'50',subtype:prefix+' Advance Allocation',source_id:advance,allocation_target:target,allocation_amount:'50',version:correctedAllocation.version}),allocation);
   await approve(allocation);assert.equal(await outstanding(),'5000');
   const excess=await saveEntry(paymentKind,creator,form({...base,amount:'1',subtype:prefix+' Advance Allocation',source_id:advance,allocation_target:target,allocation_amount:'1'}));
   await act(creator,excess,'submit');await assert.rejects(act(reviewer,excess,'approve'),/remaining advance balance/);
   const wrongParty=await saveEntry(paymentKind,creator,form({...base,party_id:party.id,amount:'1',subtype:prefix+' Advance Allocation',source_id:advance,allocation_target:target,allocation_amount:'1'})).catch(error=>error);
   if (supplier) assert.ok(wrongParty instanceof Error);
   else {await act(creator,wrongParty,'submit');await assert.rejects(act(reviewer,wrongParty,'approve'),/same client or supplier/);}
 }
 const {updateDocumentSettings}=load('document-settings');
 for (const [expenseKind,expenseSubtype] of [['transport','Haulage'],['petty_cash','Expense'],['voucher','Operating Expense'],['bill','']]) {
   const supplierId=expenseKind==='bill' ? (await pool.query("SELECT id FROM parties WHERE kind='supplier' LIMIT 1")).rows[0].id : undefined;
   const fields={title:'Additional expense',subtype:expenseSubtype,entry_date:'2026-11-17',amount:'100.10',additional_cost:'5.25',method:'Cash',...(supplierId ? {party_id:supplierId}:{}),...(expenseKind==='transport'?{job_id:job,billable:'on'}:{})};
   const expense=await saveEntry(expenseKind,creator,form(fields));
   assert.equal((await get(expense)).amount,'10535');
   assert.equal((await get(expense)).details.baseAmount,'10010');
   assert.equal((await get(expense)).details.additionalCost,'525');
   await saveEntry(expenseKind,creator,form({...fields,version:(await get(expense)).version}),expense);
   assert.equal((await get(expense)).amount,'10535','Editing must not add the cost twice');
   await assert.rejects(saveEntry(expenseKind,creator,form({...fields,additional_cost:'-1'})),/valid amount/);
   await act(creator,expense,'submit');await act(reviewer,expense,'approve');
   if(expenseKind!=='transport')assert.equal((await pool.query('SELECT sum(l.debit)::text AS total FROM posting_lines l JOIN postings p ON p.id=l.posting_id WHERE p.entry_id=$1',[expense])).rows[0].total,'10535');
   else assert.ok((await pool.query("SELECT details FROM entries WHERE kind='invoice' AND job_id=$1",[job])).rows.some(row=>row.details.invoiceLines?.some(line=>line.source===expense && line.amount==='10535')));
 }
 await assert.rejects(saveEntry('receipt',creator,form({title:'Invalid extra',subtype:'Other Receipt',entry_date:'2026-11-17',amount:'100',additional_cost:'5'})),/only for expense/);
 console.log('PASS: expense base/additional totals, editing without duplication, negative cost rejection, ledger posting and job invoice total');
 const settings=async()=> (await pool.query("SELECT * FROM document_number_settings WHERE kind='invoice'")).rows[0];
 const oldSettings=await settings();
 const settingsForm=form({prefix:'TESTINV',separator:'/',digits:'4',next_number:'9000',include_year:'on',version:oldSettings.version});
 await assert.rejects(updateDocumentSettings(creator,'invoice',settingsForm),/Administrator/);
 await updateDocumentSettings(reviewer,'invoice',settingsForm);
 await assert.rejects(updateDocumentSettings(reviewer,'invoice',settingsForm),/changed/);
 const configured=await settings();
 await assert.rejects(updateDocumentSettings(reviewer,'invoice',form({prefix:'INV',separator:'-',digits:6,next_number:'1',version:configured.version})),/backwards/);
 const automatic=await saveEntry('invoice',creator,form({title:'Automatic invoice',party_id:party.id,entry_date:'2026-11-17',amount:'10'}));
 assert.equal((await get(automatic)).document_number,'TESTINV/2026/9000');
 assert.equal((await get(automatic)).status,'draft');
 await act(creator,automatic,'submit');
 assert.equal((await get(automatic)).status,'approved');
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM postings WHERE entry_id=$1',[automatic])).rows[0].n,1);
 await assert.rejects(act(creator,automatic,'submit'),/unavailable/);
 assert.match((await pool.query("SELECT reason FROM audit_events WHERE entry_id=$1 AND action='submit'",[automatic])).rows[0].reason,/approval disabled/);
 assert.equal((await get(automatic)).automatically_finalized,true);
 await act(reviewer,automatic,'reopen','Correct automatically finalized invoice');
 assert.equal((await get(automatic)).automatically_finalized,false);
 assert.equal((await get(automatic)).status,'draft');
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM postings WHERE entry_id=$1 AND reversal_of IS NOT NULL',[automatic])).rows[0].n,1);
 await act(creator,automatic,'submit');
 assert.equal((await get(automatic)).status,'approved');
 assert.equal((await get(automatic)).revision,2);
 const {rows:[limited]}=await pool.query("INSERT INTO parties(kind,name,credit_limit) VALUES ('client','Automatic credit check',0) RETURNING id");
 const limitedInvoice=await saveEntry('invoice',creator,form({title:'Credit limit check',party_id:limited.id,entry_date:'2026-11-17',amount:'10'}));
 await assert.rejects(act(creator,limitedInvoice,'submit'),/credit limit/);
 assert.equal((await get(limitedInvoice)).status,'draft');
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM postings WHERE entry_id=$1',[limitedInvoice])).rows[0].n,0);
 await act(creator,limitedInvoice,'submit','Client credit extension agreed for this invoice');
 assert.equal((await get(limitedInvoice)).status,'approved');
 const currentSettings=await settings();
 await updateDocumentSettings(reviewer,'invoice',form({prefix:'INV',separator:'-',digits:6,next_number:currentSettings.next_number,version:currentSettings.version,approval_required:'on'}));
 assert.equal((await get(automatic)).document_number,'TESTINV/2026/9000');
 const manual=await saveEntry('invoice',creator,form({title:'Manual approval invoice',party_id:party.id,entry_date:'2026-11-17',amount:'10'}));
 await act(creator,manual,'submit');
 assert.equal((await get(manual)).status,'submitted');
 await assert.rejects(act(creator,manual,'approve'),/different person/);
 const lastSettings=await settings();
 await updateDocumentSettings(reviewer,'invoice',form({prefix:'INV',separator:'-',digits:6,next_number:lastSettings.next_number,version:lastSettings.version}));
 assert.equal((await get(manual)).status,'submitted');
 await assert.rejects(act(creator,manual,'approve'),/different person/);
 await act(reviewer,manual,'approve');
 assert.equal((await get(manual)).automatically_finalized,false);
 console.log('PASS: automatic finalization correction/reposting, credit validation rollback, explicit override and pending review preservation');
 console.log('PASS: administrator numbering settings, immutable existing numbers, stale edits, sequence floor, automatic posting and restored separate approval');
 console.log('PASS: client and supplier advance allocations, refunds, balance limits, reopening, party validation and no duplicate cash movement');
 console.log('PASS: payroll gross, deductions, net posting, revision retention, leave overlap and leave allowance');
 console.log('PASS: draft save, parent approval, self-approval rejection, concurrent approval, locked edits, reopen and corrected ledger balance');
} finally {
 if(appPool)await appPool.end();
 await setup.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');
 await setup.end();
 process.env.DATABASE_URL=original;
}
