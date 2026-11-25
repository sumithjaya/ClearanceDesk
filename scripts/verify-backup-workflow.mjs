import {randomUUID} from 'node:crypto';
import {mkdir,writeFile,readFile,readdir} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {Pool} from 'pg';
import {quoteName} from './backup-utils.mjs';

const name='clearance_backup_fixture_'+randomUUID().replaceAll('-','');
const target=new URL(process.env.DATABASE_URL);target.pathname='/'+name;target.searchParams.delete('options');
const root=path.resolve('.backups','restore-fixture-'+randomUUID());
const uploads=path.join(root,'source-uploads'),backups=path.join(root,'backups');
await mkdir(uploads,{recursive:true});await mkdir(backups);
const admin=new Pool({connectionString:process.env.DATABASE_URL});
let fixture,created=false;
async function run(script,args=[]) {
  const code=await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[fileURLToPath(new URL(script,import.meta.url)),...args],{
      env:{...process.env,DATABASE_URL:target.href,UPLOAD_DIR:uploads,BACKUP_DIR:backups},stdio:'inherit'});
    child.once('error',reject);child.once('exit',resolve);
  });
  if(code!==0)throw new Error(script+' failed.');
}
try {
  await admin.query('CREATE DATABASE '+quoteName(name));created=true;
  fixture=new Pool({connectionString:target.href});
  for(const file of (await readdir(new URL('../db/',import.meta.url))).filter(f=>f.endsWith('.sql')).sort())
    await fixture.query(await readFile(new URL('../db/'+file,import.meta.url),'utf8'));
  await fixture.query("INSERT INTO members(email,name,roles) VALUES ('backup@example.test','Backup fixture',ARRAY['staff'])");
  const {rows:[entry]}=await fixture.query("INSERT INTO entries(kind,title,creator,entry_date,revision) VALUES ('job','Restore fixture','backup@example.test','2026-11-19',2) RETURNING id");
  for(const removed of [false,true]) {
    const id=randomUUID(),bytes=Buffer.from('%PDF-1.7\nRestore fixture '+String(removed)+'\n%%EOF');
    await writeFile(path.join(uploads,id),bytes,{flag:'wx'});
    await fixture.query("INSERT INTO attachments(id,entry_id,revision_added,revision_removed,filename,media_type,byte_count,added_by) VALUES ($1,$2,1,$3,'fixture.pdf','application/pdf',$4,'backup@example.test')",[id,entry.id,removed?2:null,bytes.length]);
  }
  await run('backup.mjs');
  const directories=await readdir(backups);
  if(directories.length!==1)throw new Error('Expected exactly one fixture backup.');
  await run('verify-backup.mjs',[path.join(backups,directories[0])]);
  console.log('PASS: backup and restoration preserve both current attachments and removed files retained for revision history.');
} finally {
  if(fixture)await fixture.end();
  if(created)await admin.query('DROP DATABASE '+quoteName(name));
  await admin.end();
}
