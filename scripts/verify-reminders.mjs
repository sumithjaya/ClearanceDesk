import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { Pool } from 'pg';

const schema = 'reminder_test_' + randomUUID().replaceAll('-','');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const client = await pool.connect();
const directory = await mkdtemp(path.join(tmpdir(),'clearance-reminders-'));
const deliveries = path.join(directory,'deliveries.jsonl');
const preload = path.join(directory,'mock.mjs');
await writeFile(preload, [
"import { appendFile } from 'node:fs/promises';",
"globalThis.fetch = async (url,options) => {",
"if(url !== 'https://api.resend.com/emails') throw Error('Unexpected external request');",
"await appendFile(process.env.TEST_DELIVERIES,JSON.stringify({key:options.headers['Idempotency-Key'],payload:JSON.parse(options.body)})+'\\n');",
"if(process.env.TEST_FAILURE==='yes') throw Error('Simulated ambiguous delivery');",
"return new Response(JSON.stringify({id:'test-provider-id'}),{status:200}); };"
].join('\n'));
const url = new URL(process.env.DATABASE_URL);
url.searchParams.set('options','-c search_path='+schema);
async function runWorker(fail = false) {
  const child = spawn(process.execPath, ['--import',pathToFileURL(preload).href,'scripts/reminders.mjs','--once'], {
    env:{...process.env,DATABASE_URL:url.href,RESEND_API_KEY:'test-only',EMAIL_FROM:'agency@example.test',
      PAYMENT_INSTRUCTIONS:'Test instructions',TEST_DELIVERIES:deliveries,TEST_FAILURE:fail ? 'yes' : 'no'},
    stdio:['ignore','pipe','pipe'], windowsHide:true,
  });
  let output='';
  child.stdout.on('data',data=>{output+=data;});
  child.stderr.on('data',data=>{output+=data;});
  const code=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',resolve);});
  assert.equal(code,0,output);
}
async function sent() {
  return (await readFile(deliveries,'utf8').catch(()=>'' )).trim().split('\n').filter(Boolean).map(JSON.parse);
}
try {
  await client.query('CREATE SCHEMA '+schema);
  await client.query('SET search_path TO '+schema);
  const migrations = new URL('../db/',import.meta.url);
  for(const file of (await readdir(migrations)).filter(name=>name.endsWith('.sql')).sort()) {
    await client.query(await readFile(new URL(file,migrations),'utf8'));
  }
  await client.query("INSERT INTO members VALUES ('creator@example.test','Creator',ARRAY['finance'],true),('reviewer@example.test','Reviewer',ARRAY['finance_approver'],true)");
  const {rows:[party]} = await client.query("INSERT INTO parties(kind,name,email) VALUES ('client','Test Client','client@example.test') RETURNING id");
  const {rows:[invoice]} = await client.query(
    "INSERT INTO entries(kind,title,creator,approved_by,status,party_id,entry_date,due_on,amount) VALUES ('invoice','Reminder test','creator@example.test','reviewer@example.test','approved',$1,CURRENT_DATE,(now() AT TIME ZONE 'Asia/Colombo')::date,10000) RETURNING id",
    [party.id]);
  await client.query('UPDATE reminder_rules SET enabled=true');
  await runWorker(true);
  assert.equal((await sent()).length,1);
  await client.query("UPDATE reminder_delivery SET next_attempt=now()");
  await client.query("UPDATE entries SET amount=9000 WHERE id=$1",[invoice.id]);
  await runWorker();
  const attempts=await sent();
  assert.equal(attempts.length,2);
  assert.deepEqual(attempts[0],attempts[1]);
  await runWorker();
  assert.equal((await sent()).length,2,'Sent milestone must not resend');
  await client.query("INSERT INTO reminder_delivery(entry_id,milestone,recipient,subject,body) VALUES ($1,'queued','client@example.test','Test','Test')",[invoice.id]);
  await client.query('UPDATE reminder_rules SET enabled=false');
  await runWorker();
  assert.equal((await sent()).length,2,'Disabled schedule suppresses pending sends');
  assert.equal((await client.query("SELECT state FROM reminder_delivery WHERE milestone='queued'")).rows[0].state,'skipped');
  await client.query("INSERT INTO reminder_delivery(entry_id,milestone,recipient,subject,body,requested_by) VALUES ($1,'manual','client@example.test','Test','Test','creator@example.test')",[invoice.id]);
  await runWorker();
  assert.equal((await sent()).length,3,'Manual reminders work independently of automatic schedule');
  await client.query("UPDATE entries SET payment_hold=true WHERE id=$1",[invoice.id]);
  await client.query("INSERT INTO reminder_delivery(entry_id,milestone,recipient,subject,body,requested_by) VALUES ($1,'held','client@example.test','Test','Test','creator@example.test')",[invoice.id]);
  await runWorker();
  assert.equal((await sent()).length,3,'Invoice hold suppresses manual reminders');
  console.log('PASS: retry payload stability, duplicate prevention, disabled schedule, manual delivery and invoice hold');
} finally {
  await client.query('SET search_path TO public');
  await client.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');
  client.release();
  await pool.end();
  // directory is a fresh test-owned folder returned by mkdtemp.
  await rm(directory,{recursive:true,force:true});
}
