import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { Pool } from 'pg';

const require=createRequire(import.meta.url);
const schema='bank_test_'+randomUUID().replaceAll('-','');
const setup=new Pool({connectionString:process.env.DATABASE_URL});
const url=new URL(process.env.DATABASE_URL);
url.searchParams.set('options','-c search_path='+schema);
process.env.DATABASE_URL=url.href;
const modules=new Map();
const member={email:'finance@example.test',roles:['finance']};
function load(path) {
 if(modules.has(path))return modules.get(path);
 const source=readFileSync(new URL('../'+path+'.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const result={exports:{}};
 new Function('require','module','exports',compiled)(name=>{
   if(name==='next/cache')return {revalidatePath(){}};
   if(name==='@/lib/auth')return {requireMember:async(...roles)=>{
     if(!roles.some(role=>member.roles.includes(role)))throw new Error('Forbidden');
     return member;
   }};
   if(name.startsWith('@/'))return load(name.slice(2));
   return require(name);
 },result,result.exports);
 modules.set(path,result.exports);return result.exports;
}
let appPool;
const form=values=>{const data=new FormData();for(const [key,value] of Object.entries(values))data.set(key,value);return data;};
try {
 await setup.query('CREATE SCHEMA '+schema);
 const connection=await setup.connect();
 try {
   await connection.query('SET search_path TO '+schema);
   for(const file of readdirSync(new URL('../db/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())
     await connection.query(readFileSync(new URL('../db/'+file,import.meta.url),'utf8'));
 } finally {connection.release();}
 const {pool}=load('lib/db');appPool=pool;
 const {importBank,reconcileBank}=load('app/bank-actions');
 const {bankSummary}=load('lib/bank');
 await pool.query("INSERT INTO members(email,name,roles) VALUES ($1,'Finance',$2)",[member.email,member.roles]);
 const accounts=(await pool.query('SELECT code,id FROM accounts')).rows;
 const bank=accounts.find(a=>a.code==='1010').id;
 const cash=accounts.find(a=>a.code==='1000').id;
 const equity=accounts.find(a=>a.code==='3000').id;
 async function posting(amount,date='2026-11-15',account=bank){
   const {rows:[entry]}=await pool.query("INSERT INTO entries(kind,title,creator,entry_date) VALUES ('journal','Bank verification',$1,$2) RETURNING id",[member.email,date]);
   const {rows:[post]}=await pool.query('INSERT INTO postings(entry_id,revision,posted_on) VALUES ($1,1,$2) RETURNING id',[entry.id,date]);
   await pool.query('INSERT INTO posting_lines(posting_id,line_no,account_id,debit,credit) VALUES ($1,1,$2,$3,$4),($1,2,$5,$4,$3)',[post.id,account,Math.max(amount,0),Math.max(-amount,0),equity]);
   return post.id+'/1';
 }
 const incoming=await posting(10000);
 const outgoing=await posting(-2000);
 await posting(-500); // Outstanding cheque legitimately absent from this statement.
 const future=await posting(10000,'2026-12-01');
 const wrongAccount=await posting(10000,'2026-11-15',cash);
 function imported(reference,opening='0',closing='80',ending='2026-11-30') {
   return importBank({},form({account:bank,reference,opening,closing,ending_on:ending,
     file:new File(['reference,date,description,amount\nIN,2026-11-15,Receipt,100\nOUT,2026-11-16,Payment,-20\n'],'bank.csv',{type:'text/csv'})}));
 }
 assert.match((await imported('invalid','0','90')).error,/closing balance/);
 assert.match((await imported('early','0','80','2026-11-01')).error,/ending date/);
 assert.ok((await imported('NOV')).success);
 assert.ok((await imported('NOV')).error);
 const id=(await pool.query("SELECT id FROM bank_statements WHERE reference='NOV'")).rows[0].id;
 const lines=(await pool.query('SELECT id,transaction_ref FROM bank_statement_lines WHERE statement_id=$1',[id])).rows;
 const match=(line,chosen)=>reconcileBank(id,{},form({line:lines.find(l=>l.transaction_ref===line).id,posting:chosen,action:'match'}));
 assert.ok((await reconcileBank(id,{},form({action:'finalize'}))).error);
 assert.ok((await match('IN',wrongAccount)).error);
 assert.ok((await match('IN',future)).error);
 assert.ok((await match('OUT',incoming)).error);
 assert.ok((await match('IN',incoming)).success);
 assert.ok((await match('OUT',outgoing)).success);
 let summary=await bankSummary(pool,id);
 assert.equal(summary.ledger,'7500');
 assert.equal(summary.uncleared,'-500');
 assert.equal(summary.adjusted,'8000');
 assert.equal(summary.difference,'0');
 await pool.query('UPDATE bank_statements SET opening=1000,closing=9000 WHERE id=$1',[id]);
 assert.match((await reconcileBank(id,{},form({action:'finalize'}))).error,/adjusted ledger balance/);
 await pool.query('UPDATE bank_statements SET opening=0,closing=8000 WHERE id=$1',[id]);
 assert.ok((await reconcileBank(id,{},form({action:'finalize'}))).success);
 assert.ok((await match('IN','')).error);
 assert.ok((await imported('DUPLICATE_TRANSACTIONS')).success);
 const duplicate=(await pool.query("SELECT s.id,b.id AS line FROM bank_statements s JOIN bank_statement_lines b ON b.statement_id=s.id WHERE s.reference='DUPLICATE_TRANSACTIONS' AND b.transaction_ref='IN'")).rows[0];
 assert.ok((await reconcileBank(duplicate.id,{},form({line:duplicate.line,posting:incoming,action:'match'}))).error);
 member.roles=['staff'];
 await assert.rejects(imported('UNAUTHORIZED'),/Forbidden/);
 console.log('PASS: bank import validation, duplicate protection, ledger matching, cutoff dates, outstanding cheques, balance gate, finalized immutability, and finance authorization.');
} finally {
 if(appPool)await appPool.end();
 await setup.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');
 await setup.end();
}
