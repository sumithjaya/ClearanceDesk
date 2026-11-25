import {spawn} from 'node:child_process';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';

export async function checksum(file) {
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(file))hash.update(chunk);
  return hash.digest('hex');
}
export function quoteName(value) {return '"'+value.replaceAll('"','""')+'"';}
export async function pgRun(tool,args,databaseUrl) {
  const binary=path.join(process.env.PG_BIN || '',tool+(process.platform==='win32'?'.exe':''));
  const connection=new URL(databaseUrl);
  const env={...process.env,PGDATABASE:decodeURIComponent(connection.pathname.slice(1)),PGHOST:connection.hostname,PGPORT:connection.port || '5432',
    PGUSER:decodeURIComponent(connection.username),PGPASSWORD:decodeURIComponent(connection.password)};
  for(const [parameter,variable] of Object.entries({sslmode:'PGSSLMODE',sslrootcert:'PGSSLROOTCERT',sslcert:'PGSSLCERT',sslkey:'PGSSLKEY',options:'PGOPTIONS'}))
    if(connection.searchParams.has(parameter))env[variable]=connection.searchParams.get(parameter);
  return new Promise((resolve,reject)=>{
    // Supply connection settings through libpq environment variables, never command-line passwords.
    const child=spawn(binary,args,{env,stdio:['ignore','ignore','pipe']});
    let diagnostic='';
    child.stderr.on('data',chunk=>{diagnostic=(diagnostic+chunk.toString()).slice(-3000);});
    child.once('error',()=>reject(new Error(`Could not start ${tool}. Set PG_BIN to PostgreSQL 17's bin directory.`)));
    child.once('exit',code=>{
      for(const secret of [databaseUrl,env.PGPASSWORD].filter(Boolean))diagnostic=diagnostic.replaceAll(secret,'[redacted]');
      code===0?resolve():reject(new Error(`${tool} failed (exit ${code}): ${diagnostic.trim()}`));
    });
  });
}
