import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import {Pool} from 'pg';

// Start and stop our own production process; leave the development preview untouched.
const reservation=createServer();
await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',resolve);});
const port=reservation.address().port;
await new Promise(resolve=>reservation.close(resolve));
const base='http://127.0.0.1:'+port;
const credentials=await readFile(new URL('../admin.credentials.txt',import.meta.url),'utf8');
const email=credentials.match(/Login email: (.+)/)?.[1].trim();
const password=credentials.match(/Initial password: (.+)/)?.[1].trim();
if(!email||!password)throw new Error('Local administrator credential file is unavailable.');
const child=spawn(process.execPath,[fileURLToPath(new URL('../node_modules/next/dist/bin/next',import.meta.url)),'start','--hostname','127.0.0.1','--port',String(port)],{
  cwd:fileURLToPath(new URL('../',import.meta.url)),
  env:{...process.env,NODE_ENV:'production',BETTER_AUTH_URL:base},stdio:['ignore','ignore','pipe'],
});
let launchError;
child.once('error',error=>{launchError=error;});
child.stderr.on('data',()=>{}); // Never print server response data or credentials.
const exited=new Promise(resolve=>{child.once('exit',resolve);child.once('error',resolve);});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let cookie='';
try {
 let ready=false;
 for(let attempt=0;attempt<60;attempt++) {
   if(launchError)throw launchError;
   if(child.exitCode!==null)throw new Error('Production server exited during startup.');
   try {ready=(await fetch(base+'/login',{signal:AbortSignal.timeout(1000)})).ok;}catch{}
   if(ready)break;
   await pause(500);
 }
 assert.ok(ready,'Production server must become ready');
 const anonymous=await fetch(base+'/account',{redirect:'manual'});
 assert.ok([303,307].includes(anonymous.status));
 const login=await fetch(base+'/api/auth/sign-in/email',{method:'POST',headers:{'content-type':'application/json',origin:base},body:JSON.stringify({email,password})});
 assert.equal(login.status,200,'Production password login');
 cookie=login.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
 assert.ok(cookie);
 const routes=['/','/account','/approvals','/work','/records/job','/records/job/new','/records/receipt/new','/records/voucher/new','/records/transport/new',
   '/records/transport','/records/receipt','/records/voucher','/records/bill',
   '/records/payment-requests','/records/job-expenses','/records/cash-advances','/records/job-settlements',
   '/customs/cusdec','/customs/integrations','/finance/petty-cash/top-ups',
   '/records/voucher/new?subtype=Staff%20Advance%20%2F%20IOU','/records/voucher/new?subtype=Petty%20Cash%20Replenishment',
   '/parties/client','/parties/supplier','/parties/client?edit=new','/parties/supplier?edit=new','/accounts/chart','/accounts/ledger','/accounts/receivables','/accounts/payables','/accounts/petty-cash',
   '/accounts/advances','/accounts/bank','/accounts/reports','/accounts/reports?view=profit','/accounts/reports?view=balance','/accounts/reminders',
   '/hr/employees','/hr/attendance','/hr/leave','/hr/pay-settings','/records/payroll/new','/admin/users','/admin/audit','/admin/settings',
   '/records/job?status=approved&progress=active','/records/job?q=JOB-000001',
   '/records/invoice','/records/invoice/new','/records/bill/new','/records/journal/new',
   '/hr/profile','/hr/my-attendance','/hr/payslips','/records/leave/new'];
 for(const route of routes) {
   const response=await fetch(base+route,{headers:{cookie},redirect:'manual',signal:AbortSignal.timeout(15000)});
   assert.equal(response.status,200,'Production page '+route);
   const html=await response.text();
   assert.ok(!html.includes('id="__next_error__"') && !html.includes('Application error: a server-side exception'), 'Page must render without a server error: '+route);
   if(route==='/records/transport/new' || route==='/records/bill/new') assert.ok(html.includes('name="additional_cost"'),'Expense editor includes additional cost');
   const visibleText=html.replace(/<[^>]*>/g,'');
   if(route==='/parties/client?edit=new')assert.ok(visibleText.includes('Save Client'),'Client creation form renders');
   if(route==='/parties/supplier?edit=new')assert.ok(visibleText.includes('Save Supplier'),'Supplier creation form renders');
 }
 const db=new Pool({connectionString:process.env.DATABASE_URL});
 const pettyRedirect=await fetch(base+'/finance/petty-cash',{headers:{cookie},redirect:'manual'});
 assert.equal(pettyRedirect.status,307);
 assert.equal(pettyRedirect.headers.get('location'),'/accounts/petty-cash');
 try {
   const {rows:[jobSettlement]}=await db.query("SELECT job_id,document_number FROM entries WHERE kind='settlement' AND job_id IS NOT NULL AND title LIKE 'TEST - %' LIMIT 1");
   if(jobSettlement) {
     const response=await fetch(`${base}/records/job/${jobSettlement.job_id}?tab=settlements`,{headers:{cookie},signal:AbortSignal.timeout(15000)});
     assert.equal(response.status,200);
     const html=await response.text();
     assert.ok(html.includes('Job advances and settlements') && html.includes(jobSettlement.document_number),'Job settlement tab shows its linked settlement');
     assert.ok(html.includes(`/records/settlement/new?job=${jobSettlement.job_id}`),'Settlement creation keeps the job link');
     console.log('PASS: job operations exposes linked settlements and job-specific creation.');
   }
   const {rows:[sample]}=await db.query(`SELECT r.id,r.kind,i.document_number FROM entries r
     JOIN entries i ON i.id=(r.details->'allocation'->0->>'target')::uuid
     WHERE r.kind IN ('receipt','voucher') AND r.status='approved' AND r.title LIKE 'TEST - %' LIMIT 1`);
   if(sample){
     for(const suffix of ['', '?print=1']){
       const response=await fetch(`${base}/records/${sample.kind}/${sample.id}${suffix}`,{headers:{cookie},signal:AbortSignal.timeout(15000)});
       assert.equal(response.status,200);const html=await response.text();
       assert.ok(html.includes('Payment allocations') && html.includes(sample.document_number),'Finance can review and print the allocated document');
     }
     console.log('PASS: seeded payment allocation appears on both overview and print view.');
     const demo=JSON.parse(await readFile(new URL('../test-accounts.credentials.txt',import.meta.url),'utf8'));
     const staff=demo.accounts.find(account=>account.email==='test.staff@example.test');
     const login=await fetch(base+'/api/auth/sign-in/email',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({email:staff.email,password:staff.password})});
     assert.equal(login.status,200);
     const staffCookie=login.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
     try {
       const response=await fetch(`${base}/records/${sample.kind}/${sample.id}`,{headers:{cookie:staffCookie}});
       assert.equal(response.status,200);const html=await response.text();
       assert.ok(html.includes('Restricted document') && !html.includes(sample.document_number),'Staff cannot see restricted invoice details through allocations');
     }finally{await fetch(base+'/api/auth/sign-out',{method:'POST',headers:{cookie:staffCookie,origin:base,'content-type':'application/json'},body:'{}'});}
     console.log('PASS: staff receipt access does not disclose restricted invoice references.');
   }
 }finally{await db.end();}
 console.log(`PASS: production server, protected-page redirect, password login and ${routes.length} module pages.`);
} finally {
 if(cookie)await fetch(base+'/api/auth/sign-out',{method:'POST',headers:{cookie,origin:base,'content-type':'application/json'},body:'{}',signal:AbortSignal.timeout(3000)}).catch(()=>{});
 if(child.exitCode===null)child.kill();
 await exited;
}
