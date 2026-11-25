import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {Pool} from 'pg';
import {checksum,pgRun,quoteName} from './backup-utils.mjs';

if(!process.argv[2] || !process.env.DATABASE_URL)throw new Error('Provide the backup directory and set DATABASE_URL for a PostgreSQL server where you may create a temporary test database.');
const directory=path.resolve(process.argv[2]);
const manifest=JSON.parse(await readFile(path.join(directory,'manifest.json'),'utf8'));
assert.equal(manifest.format,1,'Supported backup format');
assert.equal(manifest.database.file,'database.dump');
assert.equal(await checksum(path.join(directory,'database.dump')),manifest.database.sha256,'Database checksum');
const ids=new Set();
for(const file of manifest.files) {
  assert.match(file.id,/^[0-9a-f-]{36}$/i);assert.ok(!ids.has(file.id));ids.add(file.id);
  const stored=path.join(directory,'uploads',file.id);
  assert.equal((await stat(stored)).size,file.bytes,'Attachment size');
  assert.equal(await checksum(stored),file.sha256,'Attachment checksum');
}
const name='clearance_restore_test_'+randomUUID().replaceAll('-','');
const target=new URL(process.env.DATABASE_URL);target.pathname='/'+name;target.searchParams.delete('options');
const admin=new Pool({connectionString:process.env.DATABASE_URL});
let restored,created=false;
try {
  await admin.query('CREATE DATABASE '+quoteName(name));created=true;
  restored=new Pool({connectionString:target.href});
  // The new test database has only PostgreSQL's empty default schema; the dump recreates it.
  await restored.query('DROP SCHEMA public');
  await pgRun('pg_restore',['--no-owner','--no-acl','--exit-on-error','--dbname='+name,path.join(directory,'database.dump')],target.href);
  const actualTables=(await restored.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(row=>row.tablename);
  assert.deepEqual(actualTables,manifest.tables.map(table=>table.name).sort(),'Restored table list');
  for(const table of manifest.tables) {
    const {rows:[count]}=await restored.query('SELECT count(*)::text AS count FROM public.'+quoteName(table.name));
    assert.equal(count.count,table.count,'Restored rows in '+table.name);
  }
  const files=(await restored.query('SELECT id,byte_count FROM attachments ORDER BY id')).rows;
  assert.equal(files.length,manifest.files.length);
  for(const file of files)assert.equal(BigInt(manifest.files.find(item=>item.id===file.id)?.bytes),BigInt(file.byte_count));
  const unbalanced=await restored.query('SELECT posting_id FROM posting_lines GROUP BY posting_id HAVING sum(debit)<>sum(credit)');
  assert.equal(unbalanced.rowCount,0,'Restored ledger is balanced');
  console.log(`PASS: restored ${actualTables.length} tables, verified row counts, ${files.length} attachment files and balanced ledger postings in a separate temporary database.`);
} finally {
  if(restored)await restored.end();
  // This exact random database was created by this invocation; never drop a supplied database.
  if(created)await admin.query('DROP DATABASE '+quoteName(name));
  await admin.end();
}
