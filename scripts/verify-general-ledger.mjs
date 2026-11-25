import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { Pool } from 'pg';

const compiled=ts.transpileModule(readFileSync(new URL('../lib/general-ledger.ts',import.meta.url),'utf8'),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
const loaded={exports:{}};
new Function('exports',compiled)(loaded.exports);
const {generalLedger}=loaded.exports;
const pool=new Pool({connectionString:process.env.DATABASE_URL});
const db=await pool.connect();
try {
 await db.query('BEGIN');
 const tag=randomUUID();
 const email=tag+'@example.test';
 await db.query("INSERT INTO members(email,name,roles) VALUES ($1,'Ledger verifier',ARRAY['finance'])",[email]);
 const {rows:[account]}=await db.query("INSERT INTO accounts(code,name,class) VALUES ($1,'Ledger verification','asset') RETURNING id",['TEST-'+tag]);
 const {rows:[offset]}=await db.query("INSERT INTO accounts(code,name,class) VALUES ($1,'Ledger offset','equity') RETURNING id",['OFFSET-'+tag]);
 async function post(amount,date) {
   const {rows:[entry]}=await db.query("INSERT INTO entries(kind,title,creator,entry_date) VALUES ('journal','Ledger verification',$1,$2) RETURNING id",[email,date]);
   const {rows:[posting]}=await db.query('INSERT INTO postings(entry_id,revision,posted_on) VALUES ($1,1,$2) RETURNING id',[entry.id,date]);
   await db.query('INSERT INTO posting_lines(posting_id,line_no,account_id,debit,credit) VALUES ($1,1,$2,$3,$4),($1,2,$5,$4,$3)',[posting.id,account.id,Math.max(amount,0),Math.max(-amount,0),offset.id]);
 }
 await post(1000,'2026-10-31');
 for(let i=0;i<305;i++)await post(100,'2026-11-15');
 await post(-500,'2026-11-30');
 await post(50000,'2026-12-01');
 const pages=[];
 for(let page=1;page<=4;page++) {
   const result=await generalLedger(db,'2026-11-01','2026-11-30',account.id,page);
   assert.equal(result.page,page);assert.equal(result.pages,4);
   assert.equal(result.count,'306');assert.equal(result.opening,'1000');assert.equal(result.closing,'31000');
   assert.equal(result.debit,'30500');assert.equal(result.credit,'500');
   assert.equal(result.rows.length,page===4?6:100);
   pages.push(...result.rows);
 }
 assert.equal(new Set(pages.map(row=>row.posting_id+'/'+row.line_no)).size,306);
 for(let i=0;i<305;i++)assert.equal(pages[i].balance,String(1000+(i+1)*100));
 assert.equal(pages.at(-1).balance,'31000');
 assert.equal(pages.at(-1).posted_on,'2026-11-30');
 const high=await generalLedger(db,'2026-11-01','2026-11-30',account.id,999);
 assert.equal(high.page,4);assert.equal(high.rows.length,6);
 const invalidPage=await generalLedger(db,'2026-11-01','2026-11-30',account.id,NaN);
 assert.equal(invalidPage.page,1);
 const empty=await generalLedger(db,'2026-11-01','2026-11-02',account.id);
 assert.equal(empty.opening,'1000');assert.equal(empty.closing,'1000');assert.equal(empty.count,'0');assert.equal(empty.rows.length,0);
 const credit=await generalLedger(db,'2026-11-01','2026-11-30',offset.id,4);
 assert.equal(credit.opening,'-1000');assert.equal(credit.closing,'-31000');assert.equal(credit.rows.at(-1).balance,'-31000');
 await assert.rejects(generalLedger(db,'2026-12-01','2026-11-01',account.id),/start date/);
 console.log('PASS: 306 ledger transactions across four pages, stable ordering, opening/running/closing balances, credit balances, date filters, empty periods and page bounds.');
} finally {
 await db.query('ROLLBACK');db.release();await pool.end();
}
