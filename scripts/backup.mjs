import {randomUUID} from 'node:crypto';
import {mkdir,copyFile,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {Pool} from 'pg';
import {checksum,pgRun,quoteName} from './backup-utils.mjs';

if(!process.env.DATABASE_URL)throw new Error('Set DATABASE_URL before creating a backup.');
const root=path.resolve(process.env.BACKUP_DIR || '.backups');
const uploads=path.resolve(process.env.UPLOAD_DIR || 'uploads');
const relative=path.relative(uploads,root);
if(!relative || (!relative.startsWith('..'+path.sep) && relative!=='..' && !path.isAbsolute(relative)))throw new Error('Store backups outside the uploads directory.');
await mkdir(root,{recursive:true,mode:0o700});
const directory=path.join(root,new Date().toISOString().replaceAll(':','-')+'-'+randomUUID());
await mkdir(directory,{mode:0o700});
await mkdir(path.join(directory,'uploads'),{mode:0o700});
const pool=new Pool({connectionString:process.env.DATABASE_URL});
const db=await pool.connect();
try {
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const snapshot=(await db.query('SELECT pg_export_snapshot() AS snapshot')).rows[0].snapshot;
  const manifest={format:1,createdAt:new Date().toISOString(),tables:[],files:[],database:{file:'database.dump',sha256:''}};
  const tables=await db.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
  for(const {tablename} of tables.rows) {
    const {rows:[count]}=await db.query('SELECT count(*)::text AS count FROM public.'+quoteName(tablename));
    manifest.tables.push({name:tablename,count:count.count});
  }
  const files=await db.query('SELECT id,byte_count FROM attachments ORDER BY id');
  for(const file of files.rows) {
    if(!/^[0-9a-f-]{36}$/i.test(file.id))throw new Error('An attachment has an invalid storage identifier.');
    const target=path.join(directory,'uploads',file.id);
    await copyFile(path.join(uploads,file.id),target);
    const size=(await stat(target)).size;
    if(BigInt(size)!==BigInt(file.byte_count))throw new Error('An attachment is incomplete; backup was not finalized.');
    manifest.files.push({id:file.id,bytes:size,sha256:await checksum(target)});
  }
  const dump=path.join(directory,'database.dump');
  await pgRun('pg_dump',['--format=custom','--no-owner','--no-acl','--schema=public','--snapshot='+snapshot,'--file='+dump],process.env.DATABASE_URL);
  manifest.database.sha256=await checksum(dump);
  await db.query('COMMIT');
  // A backup is usable only after its manifest is written successfully.
  await writeFile(path.join(directory,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log('Backup created: '+directory);
  console.log(`Captured ${manifest.tables.length} tables and ${manifest.files.length} attachment files from one database snapshot.`);
} catch(error) {
  await db.query('ROLLBACK');
  console.error('Backup incomplete; do not restore this directory: '+directory);
  throw error;
} finally {db.release();await pool.end();}
