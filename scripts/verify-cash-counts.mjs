import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import {Pool} from 'pg';

const require=createRequire(import.meta.url);
const schema='cash_count_test_'+randomUUID().replaceAll('-','');
const setup=new Pool({connectionString:process.env.DATABASE_URL});
const url=new URL(process.env.DATABASE_URL);
url.searchParams.set('options','-c search_path='+schema);process.env.DATABASE_URL=url.href;
const creator={email:'creator@example.test',name:'Creator',roles:['finance','finance_approver']};
const reviewer={email:'reviewer@example.test',name:'Reviewer',roles:['finance_approver']};
let member=creator;
const modules=new Map();
function load(file) {
 if(modules.has(file))return modules.get(file);
 if(file==='lib/auth') {
   const source=readFileSync(new URL('../lib/auth.ts',import.meta.url),'utf8').match(/export function has\([\s\S]*?\n}/)[0];
   const result={requireMember:async(...roles)=>{if(!roles.some(r=>member.roles.includes(r)))throw new Error('Forbidden');return member;}};
   new Function('exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(result);
   return result;
 }
 const compiled=ts.transpileModule(readFileSync(new URL('../'+file+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const result={exports:{}};
 new Function('require','module','exports',compiled)(name=>name==='next/cache'?{revalidatePath(){}}:name.startsWith('@/')?load(name.slice(2)):require(name),result,result.exports);
 modules.set(file,result.exports);return result.exports;
}
const form=values=>{const data=new FormData();for(const [k,v] of Object.entries(values))data.set(k,String(v));return data;};
let appPool;
try {
 await setup.query('CREATE SCHEMA '+schema);
 const connection=await setup.connect();
 try {
   await connection.query('SET search_path TO '+schema);
   for(const file of readdirSync(new URL('../db/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())await connection.query(readFileSync(new URL('../db/'+file,import.meta.url),'utf8'));
 } finally {connection.release();}
 const {pool}=load('lib/db');appPool=pool;
 const {saveCashCount,reviewCashCount}=load('app/cash-actions');
 for(const person of [creator,reviewer])await pool.query('INSERT INTO members(email,name,roles) VALUES ($1,$2,$3)',[person.email,person.name,person.roles]);
 assert.ok((await saveCashCount({},form({date:'2026-11-19',amount:'25',notes:'Initial count'}))).success);
 const id=(await pool.query('SELECT id FROM cash_counts')).rows[0].id;
 const get=async()=>(await pool.query('SELECT * FROM cash_counts WHERE id=$1',[id])).rows[0];
 const review=(action,reason='')=>reviewCashCount(id,{},form({action,reason}));
 assert.equal((await get()).counted,'2500');assert.equal((await get()).expected,'0');
 member=reviewer;
 assert.ok((await review('submit')).error);
 assert.ok((await saveCashCount({},form({id,date:'2026-11-19',amount:'20'}))).error);
 member=creator;assert.ok((await review('submit')).success);
 assert.ok((await review('approve')).error);
 assert.ok((await saveCashCount({},form({id,date:'2026-11-19',amount:'20'}))).error);
 member=reviewer;assert.ok((await review('return')).error);
 assert.ok((await review('return','Recount the notes')).success);
 assert.equal((await get()).status,'draft');
 const audit=(await pool.query("SELECT reason FROM audit_events WHERE cash_count_id=$1 AND action='Cash count return'",[id])).rows[0];
 assert.equal(audit.reason,'Recount the notes');
 member=creator;assert.ok((await saveCashCount({},form({id,date:'2026-11-19',amount:'20',notes:'Recounted'}))).success);
 assert.ok((await review('submit')).success);
 member=reviewer;
 const attempts=await Promise.all([review('approve'),review('approve')]);
 assert.equal(attempts.filter(a=>a.success).length,1);assert.equal(attempts.filter(a=>a.error).length,1);
 assert.equal((await get()).status,'approved');assert.equal((await get()).approved_by,reviewer.email);
 assert.ok((await review('return','Too late')).error);
 member=creator;assert.ok((await saveCashCount({},form({id,date:'2026-11-19',amount:'30'}))).error);
 member={...creator,roles:['staff']};await assert.rejects(saveCashCount({},form({date:'2026-11-19',amount:'10'})),/Forbidden/);
 assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_events WHERE cash_count_id=$1 AND action='Cash count approve'",[id])).rows[0].n,1);
 console.log('PASS: cash-count drafts, ownership, submission, separate approval, required return reasons, correction, concurrent approvals, approved locks and linked audit history.');
} finally {
 if(appPool)await appPool.end();await setup.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await setup.end();
}
