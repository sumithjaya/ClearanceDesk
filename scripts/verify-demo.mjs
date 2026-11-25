import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import ts from 'typescript';
import * as betterAuth from 'better-auth';
const root=fileURLToPath(new URL('../',import.meta.url));
const credentials=JSON.parse(readFileSync(path.join(root,'test-accounts.credentials.txt'),'utf8'));
const require=createRequire(import.meta.url),modules=new Map();
function load(name){
 if(modules.has(name))return modules.get(name);
 const mod={exports:{}};modules.set(name,mod.exports);
 const source=ts.transpileModule(readFileSync(path.join(root,'lib',name+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','module','exports',source)(p=>p==='better-auth'?betterAuth:p==='next/headers'?{headers(){throw Error('No browser session in verifier');}}:p==='next/navigation'?{}:p.startsWith('./')?load(p.slice(2)):require(p),mod,mod.exports);return mod.exports;
}
const {pool}=load('db');
try{
 const {getAuth,roles}=load('auth'),permissions=load('permissions');
 const base=process.env.BETTER_AUTH_URL;
 const auth=getAuth();
 for(const account of credentials.accounts){
  const member=(await pool.query('SELECT email,name,roles FROM members WHERE email=$1 AND active',[account.email])).rows[0];assert.ok(member);
  assert.deepEqual(member.roles,account.roles);
  const response=await auth.handler(new Request(base+'/api/auth/sign-in/email',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({email:account.email,password:account.password})}));
  assert.equal(response.status,200,'Login for '+account.email);
  const cookie=response.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');assert.ok(cookie);
  await auth.handler(new Request(base+'/api/auth/sign-out',{method:'POST',headers:{origin:base,cookie,'content-type':'application/json'},body:'{}'}));
  for(const [kind,reviewRole]of [['job','approver'],['invoice','finance_approver'],['leave','hr_approver'],['payroll','payroll_approver']])assert.equal(permissions.canReview(member,kind),member.roles.includes(reviewRole));
  for(const [kind,allowed]of [['invoice',['finance','finance_approver']],['payroll',['payroll','payroll_approver']]])assert.equal(permissions.canCreate(member,kind),allowed.some(r=>member.roles.includes(r)));
 }
 assert.ok(roles.every(role=>credentials.accounts.some(account=>account.roles.includes(role))));
 const tables=(await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name")).rows;
 const report=[];
 for(const {table_name}of tables){
  if(['session','verification','schema_migrations'].includes(table_name))continue;
  const count=Number((await pool.query('SELECT count(*) AS count FROM "'+table_name.replaceAll('"','""')+'"')).rows[0].count);
  assert.ok(count>0,'Sample data for '+table_name);report.push({table:table_name,rows:count});
 }
 const unbalanced=await pool.query('SELECT posting_id FROM posting_lines GROUP BY posting_id HAVING sum(debit)<>sum(credit)');assert.equal(unbalanced.rowCount,0);
 assert.equal((await pool.query("SELECT 1 FROM parties WHERE name LIKE 'TEST - %' AND NOT reminders_paused")).rowCount,0);
 assert.equal((await pool.query("SELECT 1 FROM reminder_delivery WHERE milestone='TEST-preview' AND state<>'skipped'")).rowCount,0);
 console.log(`PASS: ${credentials.accounts.length} working logins, all ${roles.length} roles, review/creation permissions, balanced postings and ${report.length} populated application tables.`);
 console.log(JSON.stringify(report,null,2));
}finally{await pool.end();}
