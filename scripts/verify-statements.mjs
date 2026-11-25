import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { Pool, types } from 'pg';

types.setTypeParser(1082,value=>value);
const compiled=ts.transpileModule(readFileSync(new URL('../lib/party-statement.ts',import.meta.url),'utf8'),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
const module={exports:{}};
new Function('exports',compiled)(module.exports);
const {partyStatement}=module.exports;
const pool=new Pool({connectionString:process.env.DATABASE_URL});
const db=await pool.connect();
try {
 await db.query('BEGIN');
 const email='statement-test-'+Date.now()+'@example.test';
 await db.query("INSERT INTO members(email,name,roles) VALUES ($1,'Statement test',ARRAY['finance'])",[email]);
 const {rows:[client]}=await db.query("INSERT INTO parties(kind,name) VALUES ('client','Statement test') RETURNING id");
 const {rows:[supplier]}=await db.query("INSERT INTO parties(kind,name) VALUES ('supplier','Statement test') RETURNING id");
 const accounts=new Map((await db.query('SELECT code,id FROM accounts')).rows.map(a=>[a.code,a.id]));
 async function movement(party,code,signed,date,reversal=null,entry=null){
   if(!entry)entry=(await db.query("INSERT INTO entries(kind,title,creator,entry_date,party_id) VALUES ('journal','Statement fixture',$1,$2,$3) RETURNING id",[email,date,party])).rows[0].id;
   const post=(await db.query('INSERT INTO postings(entry_id,revision,posted_on,reversal_of) VALUES ($1,1,$2,$3) RETURNING id',[entry,date,reversal])).rows[0].id;
   await db.query('INSERT INTO posting_lines(posting_id,line_no,account_id,debit,credit) VALUES ($1,1,$2,$3,$4),($1,2,$5,$4,$3)',[post,accounts.get(code),Math.max(signed,0),Math.max(-signed,0),accounts.get('3000')]);
   return {post,entry};
 }
 await movement(client.id,'1100',10000,'2026-10-01');
 await movement(client.id,'1100',5000,'2026-11-01');
 const receipt=await movement(client.id,'1100',-4000,'2026-11-02');
 await movement(client.id,'1100',4000,'2026-11-03',receipt.post,receipt.entry);
 await movement(client.id,'2100',-2000,'2026-11-04');
 await movement(client.id,'1100',90000,'2026-12-01');
 await movement(supplier.id,'2000',-20000,'2026-10-01');
 await movement(supplier.id,'2000',-5000,'2026-11-01');
 await movement(supplier.id,'2000',7000,'2026-11-02');
 await movement(supplier.id,'1150',2000,'2026-11-03');
 const receivable=await partyStatement(db,client.id,false,'2026-11-01','2026-11-30');
 assert.equal(receivable.opening,'10000');
 assert.equal(receivable.closing,'13000');
 assert.equal(receivable.debit,'9000');
 assert.equal(receivable.credit,'6000');
 assert.deepEqual(receivable.movements.map(m=>m.balance),['15000','11000','15000','13000']);
 assert.equal(receivable.movements[2].reversal_of,receipt.post);
 const payable=await partyStatement(db,supplier.id,true,'2026-11-01','2026-11-30');
 assert.equal(payable.opening,'20000');
 assert.equal(payable.closing,'16000');
 assert.deepEqual(payable.movements.map(m=>m.balance),['25000','18000','16000']);
 const wrongType=await partyStatement(db,client.id,true,'2026-11-01','2026-11-30');
 assert.equal(wrongType.closing,'0');
 const quiet=await partyStatement(db,client.id,false,'2026-11-20','2026-11-30');
 assert.equal(quiet.opening,'13000');assert.equal(quiet.closing,'13000');assert.equal(quiet.movements.length,0);
 await assert.rejects(partyStatement(db,client.id,false,'2026-12-01','2026-11-01'),/start date/);
 console.log('PASS: customer and supplier statements, opening balances, payments, advances, reversals, running balances, date cutoff and party isolation.');
} finally {
 await db.query('ROLLBACK');db.release();await pool.end();
}
