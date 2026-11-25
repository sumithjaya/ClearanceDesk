import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {Pool,types} from 'pg';
types.setTypeParser(1082,value=>value);
const pool=new Pool({connectionString:process.env.DATABASE_URL});
const client=await pool.connect();
const compile=name=>ts.transpileModule(readFileSync(new URL('../lib/'+name+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const domain={exports:{}};
new Function('module','exports',compile('domain'))(domain,domain.exports);
const loaded={exports:{}};
new Function('require','module','exports',compile('payment-reminders'))(
  name=>{
    if(name==='./db')return {pool:client};
    if(name==='./domain')return domain.exports;
    if(name==='./auth')return {has:(member,...roles)=>roles.some(role=>member.roles.includes(role))};
    throw Error('Unexpected module '+name);
  },loaded,loaded.exports);
try {
 await client.query('BEGIN');
 const key=randomUUID();
 const owner='owner-'+key+'@example.test',other='other-'+key+'@example.test',reviewer='finance-'+key+'@example.test';
 for(const email of [owner,other,reviewer])await client.query("INSERT INTO members(email,name,roles) VALUES ($1,'Test',ARRAY['staff'])",[email]);
 const {rows:[employee]}=await client.query("INSERT INTO employees(email,employee_no,full_name,started_on) VALUES ($1,$2,'Test Employee',CURRENT_DATE) RETURNING id",[owner,key]);
 const {rows:[advance]}=await client.query("INSERT INTO entries(kind,subtype,title,creator,approved_by,status,employee_id,entry_date,due_on,amount) VALUES ('voucher','Staff Advance / IOU','Test Advance',$1,$2,'approved',$3,CURRENT_DATE,CURRENT_DATE,1000) RETURNING id",[reviewer,other,employee.id]);
 const {rows:[bill]}=await client.query("INSERT INTO entries(kind,title,creator,approved_by,status,entry_date,due_on,amount) VALUES ('bill','Test Bill',$1,$2,'approved',CURRENT_DATE,CURRENT_DATE,2000) RETURNING id",[owner,reviewer]);
 const read=(email,roles)=>loaded.exports.pendingPayments({email,name:'Test',roles});
 const own=await read(owner,['staff']);
 assert.ok(own.some(row=>row.id===advance.id));
 assert.ok(!own.some(row=>row.id===bill.id));
 assert.ok(!(await read(other,['staff'])).some(row=>row.id===advance.id));
 const finance=await read(reviewer,['finance']);
 assert.ok(finance.some(row=>row.id===advance.id));
 assert.ok(finance.some(row=>row.id===bill.id));
 await client.query("INSERT INTO entries(kind,title,creator,approved_by,status,source_id,employee_id,entry_date,amount) VALUES ('settlement','Settlement',$1,$2,'approved',$3,$4,CURRENT_DATE,1000)",[owner,reviewer,advance.id,employee.id]);
 assert.ok(!(await read(owner,['staff'])).some(row=>row.id===advance.id));
 console.log('PASS: employees see own IOUs, finance sees bills and IOUs, settled advances leave the reminder list');
} finally {await client.query('ROLLBACK');client.release();await pool.end();}
