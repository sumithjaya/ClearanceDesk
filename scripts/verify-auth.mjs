import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import {Pool} from 'pg';
import * as betterAuth from 'better-auth';
import {hashPassword} from 'better-auth/crypto';

const require=createRequire(import.meta.url);
const schema='auth_test_'+randomUUID().replaceAll('-','');
const setup=new Pool({connectionString:process.env.DATABASE_URL});
const url=new URL(process.env.DATABASE_URL);
url.searchParams.set('options','-c search_path='+schema);process.env.DATABASE_URL=url.href;
process.env.BETTER_AUTH_URL='http://localhost:3000';
process.env.BETTER_AUTH_SECRET=randomBytes(32).toString('hex');
const modules=new Map();
function load(file) {
 if(modules.has(file))return modules.get(file);
 const compiled=ts.transpileModule(readFileSync(new URL('../lib/'+file+'.ts',import.meta.url),'utf8'),{
   compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
 }).outputText;
 const result={exports:{}};
 new Function('require','module','exports',compiled)(name=>{
   if(name==='better-auth')return betterAuth;
   if(name==='next/headers')return {headers(){throw new Error('Use actual auth HTTP handler for this test');}};
   if(name==='next/navigation')return {};
   if(name.startsWith('./'))return load(name.slice(2));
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
   for(const file of readdirSync(new URL('../db/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())await connection.query(readFileSync(new URL('../db/'+file,import.meta.url),'utf8'));
 } finally {connection.release();}
 const {pool}=load('db');appPool=pool;
 const {getAuth}=load('auth');const auth=getAuth();
 const email='auth-verifier@example.test',id=randomUUID();
 const original=randomBytes(24).toString('base64url'),replacement=randomBytes(24).toString('base64url');
 await pool.query("INSERT INTO members(email,name,roles) VALUES ($1,'Auth verifier',ARRAY['staff'])",[email]);
 await pool.query('INSERT INTO "user"(id,name,email,"emailVerified") VALUES ($1,$2,$3,true)',[id,'Auth verifier',email]);
 await pool.query('INSERT INTO account(id,"accountId","providerId","userId",password) VALUES ($1,$2,\'credential\',$2,$3)',[randomUUID(),id,await hashPassword(original)]);
 const call=(route,body,cookie='')=>auth.handler(new Request('http://localhost:3000/api/auth/'+route,{
   method:body?'POST':'GET',headers:{origin:'http://localhost:3000','content-type':'application/json',cookie},...(body?{body:JSON.stringify(body)}:{})
 }));
 const cookies=response=>response.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ');
 const login=await call('sign-in/email',{email,password:original});assert.equal(login.status,200);
 const first=cookies(login);assert.ok(first);
 const second=cookies(await call('sign-in/email',{email,password:original}));
 assert.equal((await call('sign-up/email',{email:'uninvited@example.test',name:'Uninvited',password:original})).status,400);
 assert.equal((await call('change-password',{currentPassword:original,newPassword:replacement,revokeOtherSessions:true})).status,401);
 assert.equal((await call('change-password',{currentPassword:'incorrect-current-password',newPassword:replacement,revokeOtherSessions:true},first)).status,400);
 assert.equal((await call('change-password',{currentPassword:original,newPassword:'short',revokeOtherSessions:true},first)).status,400);
 const changed=await call('change-password',{currentPassword:original,newPassword:replacement,revokeOtherSessions:true},first);
 assert.equal(changed.status,200);
 const current=cookies(changed);assert.ok(current);
 assert.equal(await (await call('get-session',null,first)).json(),null);
 assert.equal(await (await call('get-session',null,second)).json(),null);
 assert.ok((await (await call('get-session',null,current)).json()).user);
 assert.equal((await call('sign-in/email',{email,password:original})).status,401);
 assert.equal((await call('sign-in/email',{email,password:replacement})).status,200);
 const hash=(await pool.query('SELECT password FROM account WHERE "userId"=$1',[id])).rows[0].password;
 assert.notEqual(hash,replacement);assert.notEqual(hash,original);
 await pool.query('UPDATE members SET active=false WHERE email=$1',[email]);
 assert.notEqual((await call('sign-in/email',{email,password:replacement})).status,200);
 console.log('PASS: real authentication handler, current-password validation, password length, anonymous rejection, session rotation, old-password rejection, disabled-member login and disabled public signup.');
} finally {
 if(appPool)await appPool.end();await setup.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await setup.end();
}
