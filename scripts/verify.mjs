import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to the local acceptance-test database.');
const checks=[
  'verify-customs-csv.mjs',
  'verify-job-invoices.mjs','verify-auth.mjs','verify-workflow.mjs','verify-ledger.mjs','verify-bank.mjs',
  'verify-statements.mjs','verify-general-ledger.mjs','verify-cash-counts.mjs',
  'verify-attachments.mjs','verify-payment-reminders.mjs','verify-reminders.mjs',
];
let failed=0;
for(const check of checks) {
  console.log('\nRunning '+check);
  const code=await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[fileURLToPath(new URL(check,import.meta.url))],{stdio:'inherit',env:process.env});
    child.once('error',reject);
    child.once('exit',(code,signal)=>resolve(signal?1:code??1));
  });
  if(code!==0)failed++;
}
console.log(`\nVerification: ${checks.length-failed}/${checks.length} checks passed.`);
process.exitCode=failed?1:0;
