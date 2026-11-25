import {randomUUID,randomBytes} from 'node:crypto';
import {readFile,readdir,mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Pool} from 'pg';
import {hashPassword} from 'better-auth/crypto';

const schema='browser_test_'+randomUUID().replaceAll('-','');
const setup=new Pool({connectionString:process.env.DATABASE_URL});
const target=new URL(process.env.DATABASE_URL);target.searchParams.set('options','-c search_path='+schema);
const port=Number(process.env.BROWSER_TEST_PORT || '3102');
const fixtureRoot=await mkdtemp(path.join(tmpdir(),'clearance-browser-'));
const fixtureEnv={...process.env,NODE_ENV:'production',DATABASE_URL:target.href,UPLOAD_DIR:path.join(fixtureRoot,'uploads'),BETTER_AUTH_URL:'http://localhost:'+port,BETTER_AUTH_SECRET:randomBytes(32).toString('hex')};
let server,created=false;
try {
  await setup.query('CREATE SCHEMA '+schema);created=true;
  const db=await setup.connect();
  try {
    await db.query('SET search_path TO '+schema);
    for(const file of (await readdir(new URL('../db/',import.meta.url))).filter(f=>f.endsWith('.sql')).sort())await db.query(await readFile(new URL('../db/'+file,import.meta.url),'utf8'));
    for(const role of ['creator','reviewer']) {
      const email=role+'@browser.example.test',id=randomUUID();
      const roles=role==='creator'?['staff','finance','hr','payroll']:['staff','approver','finance_approver','hr_approver','payroll_approver','admin'];
      await db.query('INSERT INTO members(email,name,roles) VALUES ($1,$2,$3)',[email,'Browser '+role,roles]);
      await db.query('INSERT INTO "user"(id,name,email,"emailVerified") VALUES ($1,$2,$3,true)',[id,'Browser '+role,email]);
      await db.query('INSERT INTO account(id,"accountId","providerId","userId",password) VALUES ($1,$2,\'credential\',$2,$3)',[randomUUID(),id,await hashPassword('Temporary-Browser-Check-26!')]);
    }
    await db.query("INSERT INTO parties(kind,name,credit_limit,terms_days) VALUES ('client','Browser Test Client',10000000,30)");
  } finally {db.release();}
  if(process.env.BROWSER_DEMO==='1')await new Promise((resolve,reject)=>{
    const seed=spawn(process.execPath,[fileURLToPath(new URL('./seed-demo.mjs',import.meta.url)),'--apply'],{env:fixtureEnv,stdio:['ignore','ignore','inherit']});
    seed.once('error',reject);seed.once('exit',code=>code===0?resolve():reject(Error('Browser demo seed failed.')));
  });
  server=spawn(process.execPath,[fileURLToPath(new URL('../node_modules/next/dist/bin/next',import.meta.url)),'start','--hostname','127.0.0.1','--port',String(port)],{
    env:fixtureEnv,stdio:['ignore','inherit','inherit']});
  console.log('Browser fixture: http://localhost:'+port+'. Send stop on stdin when finished.');
  await new Promise((resolve,reject)=>{
    process.stdin.on('data',data=>{if(data.toString().includes('stop'))resolve();});process.stdin.resume();
    process.once('SIGINT',resolve);server.once('error',reject);server.once('exit',resolve);
  });
} finally {
  process.stdin.pause();
  if(server && server.exitCode===null) {const exited=new Promise(resolve=>server.once('exit',resolve));server.kill();await exited;}
  if(created)await setup.query('DROP SCHEMA '+schema+' CASCADE');
  const resolved=path.resolve(fixtureRoot),parent=path.resolve(tmpdir());
  if(path.dirname(resolved)!==parent || !path.basename(resolved).startsWith('clearance-browser-'))throw Error('Invalid temporary cleanup path.');
  await rm(resolved,{recursive:true,force:true});
  await setup.end();console.log('Browser fixture stopped and test schema removed.');
}
