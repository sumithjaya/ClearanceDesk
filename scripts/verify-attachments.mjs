import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import ts from 'typescript';
import {Pool} from 'pg';

const require=createRequire(import.meta.url);
const schema='attachments_test_'+randomUUID().replaceAll('-','');
const setup=new Pool({connectionString:process.env.DATABASE_URL});
const url=new URL(process.env.DATABASE_URL);
url.searchParams.set('options','-c search_path='+schema);
process.env.DATABASE_URL=url.href;
const directory=await mkdtemp(path.join(tmpdir(),'clearance-attachments-'));
process.env.UPLOAD_DIR=directory;
process.env.BETTER_AUTH_URL='http://localhost:3000';
const creator={email:'creator@example.test',name:'Creator',roles:['staff','payroll']};
const reviewer={email:'reviewer@example.test',name:'Reviewer',roles:['staff','payroll_approver']};
let member=creator;
const modules=new Map();
function load(file) {
 if(modules.has(file))return modules.get(file);
 if(file==='lib/auth') {
   const source=readFileSync(new URL('../lib/auth.ts',import.meta.url),'utf8').match(/export function has\([\s\S]*?\n}/)[0];
   const exports={currentMember:async()=>member};
   new Function('exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(exports);
   return exports;
 }
 const compiled=ts.transpileModule(readFileSync(new URL('../'+file+'.ts',import.meta.url),'utf8'),{
   compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}
 }).outputText;
 const result={exports:{}};
 new Function('require','module','exports',compiled)(name=>{
   if(name.startsWith('@/'))return load(name.slice(2));
   if(name.startsWith('./'))return load(path.posix.join(path.posix.dirname(file),name));
   return require(name);
 },result,result.exports);
 modules.set(file,result.exports);return result.exports;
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
 const {pool}=load('lib/db');appPool=pool;
 const {POST}=load('app/api/records/[id]/attachments/route');
 const {GET}=load('app/api/attachments/[id]/route');
 for(const person of [creator,reviewer])await pool.query('INSERT INTO members(email,name,roles) VALUES ($1,$2,$3)',[person.email,person.name,person.roles]);
 const {rows:[entry]}=await pool.query("INSERT INTO entries(kind,title,creator,entry_date) VALUES ('payroll','Attachment verification',$1,'2026-11-01') RETURNING id",[creator.email]);
 const uploadContext={params:Promise.resolve({id:entry.id})};
 const pdf=Buffer.from('%PDF-1.7\nAttachment verification\n%%EOF');
 const form=(bytes=pdf,name='receipt.pdf')=>{const data=new FormData();data.set('file',new File([bytes],name));return data;};
 const upload=(data=form(),origin='http://localhost:3000',extra={})=>POST(new Request('http://localhost:3000/api/records/'+entry.id+'/attachments',{
   method:'POST',headers:{origin,...extra},body:data
 }),uploadContext);
 assert.equal((await upload(form(),'http://elsewhere.test')).status,403);
 member=null;assert.equal((await upload()).status,401);
 member=reviewer;assert.equal((await upload()).status,404);
 member=creator;
 assert.equal((await upload(form(Buffer.from('<script>bad</script>')))).status,415);
 const malformed=new Request('http://localhost:3000/upload',{method:'POST',headers:{origin:'http://localhost:3000','content-type':'multipart/form-data; boundary=missing'},body:'invalid'});
 assert.equal((await POST(malformed,uploadContext)).status,400);
 assert.equal((await upload(form(Buffer.alloc(5*1024*1024)),'http://localhost:3000',{'content-length':'1'})).status,413);
 assert.equal((await upload()).status,303); // No Content-Length header: streamed multipart is supported.
 const {rows:[file]}=await pool.query('SELECT * FROM attachments WHERE entry_id=$1',[entry.id]);
 assert.equal(file.filename,'receipt.pdf');assert.equal(file.media_type,'application/pdf');
 assert.equal((await pool.query('SELECT version FROM entries WHERE id=$1',[entry.id])).rows[0].version,2);
 const download=()=>GET(new Request('http://localhost:3000/api/attachments/'+file.id),{params:Promise.resolve({id:file.id})});
 member={...reviewer,roles:['staff']};assert.equal((await download()).status,404);
 member=reviewer;
 const read=await download();assert.equal(read.status,200);
 assert.equal(read.headers.get('cache-control'),'private, no-store');
 assert.equal(read.headers.get('x-content-type-options'),'nosniff');
 assert.deepEqual(Buffer.from(await read.arrayBuffer()),pdf);
 member=creator;
 await pool.query("UPDATE entries SET status='approved',approved_by=$2 WHERE id=$1",[entry.id,reviewer.email]);
 assert.equal((await upload()).status,404);
 await pool.query("UPDATE entries SET status='draft',approved_by=NULL,revision=2 WHERE id=$1",[entry.id]);
 const remove=new FormData();remove.set('remove',file.id);
 assert.equal((await upload(remove)).status,303);
 assert.equal((await pool.query('SELECT revision_removed FROM attachments WHERE id=$1',[file.id])).rows[0].revision_removed,2);
 assert.equal((await download()).status,200); // Audit history retains the original file after removal.
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM audit_events WHERE entry_id=$1',[entry.id])).rows[0].n,2);
 assert.equal((await readdir(directory)).length,1);
 console.log('PASS: attachment upload/download, actual size limit, malformed forms, type rejection, origin and role protection, approved-record locks, revision history and audit events.');
} finally {
 if(appPool)await appPool.end();
 await setup.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await setup.end();
 // Only the unique directory created above is removed; verify it stays under the temporary root.
 const relative=path.relative(path.resolve(tmpdir()),path.resolve(directory));
 if(relative && !relative.startsWith('..') && !path.isAbsolute(relative))await rm(directory,{recursive:true,force:true});
}
