import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync,existsSync} from 'node:fs';
import {writeFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import {Pool,types} from 'pg';
import {hashPassword,verifyPassword} from 'better-auth/crypto';

// Deliberately opt-in: populates the configured working database, not a disposable schema.
if(!process.argv.includes('--apply'))throw Error('Use --apply to add clearly marked TEST data to DATABASE_URL.');
types.setTypeParser(1082,value=>value);
const root=fileURLToPath(new URL('../',import.meta.url));
const credentialPath=path.join(root,'test-accounts.credentials.txt');
const roleNames=['staff','approver','finance','finance_approver','hr','hr_approver','payroll','payroll_approver','admin'];
const profiles=[...roleNames.map(role=>({email:`test.${role}@example.test`,name:`TEST ${role.replaceAll('_',' ')}`,roles:role==='staff'?['staff']:['staff',role]})),
 {email:'test.manager@example.test',name:'TEST Full Access Manager',roles:roleNames}];
let credentials;
if(existsSync(credentialPath))credentials=JSON.parse(readFileSync(credentialPath,'utf8'));
else {
 credentials={notice:'LOCAL TEST ACCOUNTS ONLY. Passwords are private. Existing administrator is unchanged.',accounts:profiles.map(p=>({...p,password:randomBytes(18).toString('base64url')}))};
 await writeFile(credentialPath,JSON.stringify(credentials,null,2)+'\n',{flag:'wx',mode:0o600});
}
const pool=new Pool({connectionString:process.env.DATABASE_URL});
const db=await pool.connect();
const require=createRequire(import.meta.url),modules=new Map();
function load(name){
 if(name==='db')return {pool:db,transaction:fn=>fn(db)};
 if(name==='auth')return {has:(member,...wanted)=>wanted.some(r=>member.roles.includes(r))};
 if(modules.has(name))return modules.get(name);
 const compiled=ts.transpileModule(readFileSync(path.join(root,'lib',name+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const mod={exports:{}};modules.set(name,mod.exports);
 new Function('require','module','exports',compiled)(p=>p.startsWith('./')?load(p.slice(2)):require(p),mod,mod.exports);return mod.exports;
}
const form=values=>{const f=new FormData();for(const [key,value]of Object.entries(values))for(const v of Array.isArray(value)?value:[value])f.append(key,String(v));return f;};
try {
 await db.query('BEGIN');await db.query('SELECT pg_advisory_xact_lock(21348159)');
 for(const profile of profiles){
  const login=credentials.accounts.find(a=>a.email===profile.email);if(!login?.password)throw Error('Test credential file is incomplete.');
  const found=await db.query('SELECT id FROM "user" WHERE email=$1',[profile.email]);
  if(found.rowCount){
   const account=await db.query('SELECT password FROM account WHERE "userId"=$1 AND "providerId"=\'credential\'',[found.rows[0].id]);
   if(!account.rowCount || !await verifyPassword({hash:account.rows[0].password,password:login.password}))throw Error('Existing test login differs from the local credential file; credentials preserved.');
   const member=await db.query('SELECT name,roles FROM members WHERE email=$1',[profile.email]);
   if(member.rows[0]?.name!==profile.name || JSON.stringify(member.rows[0]?.roles)!==JSON.stringify(profile.roles))throw Error('Existing test role differs; account preserved.');
  }else{
   const id=randomUUID();
   await db.query('INSERT INTO members(email,name,roles) VALUES ($1,$2,$3)',[profile.email,profile.name,profile.roles]);
   await db.query('INSERT INTO "user"(id,name,email,"emailVerified") VALUES ($1,$2,$3,true)',[id,profile.name,profile.email]);
   await db.query('INSERT INTO account(id,"accountId","providerId","userId",password) VALUES ($1,$2,\'credential\',$2,$3)',[randomUUID(),id,await hashPassword(login.password)]);
  }
 }
 const seeded=await db.query("SELECT 1 FROM audit_events WHERE action='TEST seed completed v1'");
 if(!seeded.rowCount){
 const person=role=>profiles.find(p=>p.email===`test.${role}@example.test`);
 const maker=person('finance'),reviewer=person('finance_approver'),staff=person('staff');
 const {saveEntry,transitionEntry}=load('entries');
 const date='2026-11-21';
 const get=async id=>(await db.query('SELECT * FROM entries WHERE id=$1',[id])).rows[0];
 const move=async(id,actor,action)=>transitionEntry(actor,id,(await get(id)).version,action,'TEST sample workflow');
 const create=async(kind,title,values={},status='approved',creator=maker,approver=reviewer)=>{
  const id=await saveEntry(kind,creator,form({title:'TEST - '+title,entry_date:date,notes:'TEST DATA - fictional demonstration record',...values}));
  if(kind==='invoice')await db.query('UPDATE entries SET payment_hold=true WHERE id=$1',[id]);
  if(status!=='draft')await move(id,creator,'submit');
  if(status==='approved')await move(id,approver,'approve');return id;
 };
 const party=async(kind,name)=> (await db.query('INSERT INTO parties(kind,name,email,address,credit_limit,terms_days,reminders_paused) VALUES ($1,$2,$3,$4,100000000,14,true) RETURNING id',[kind,'TEST - '+name,'demo-'+kind+'@example.test','Fictional test address, Colombo'])).rows[0].id;
 const client=await party('client','Lanka Textile Imports'),client2=await party('client','Island Electronics'),supplier=await party('supplier','Port Transport Services');
 await db.query("INSERT INTO accounts(code,name,class) VALUES ('TEST-5990','TEST - Training Expenses','expense') ON CONFLICT(code) DO NOTHING");
 const accounts=new Map((await db.query('SELECT code,id FROM accounts')).rows.map(a=>[a.code,a.id]));
 const employees=[];
 for(const [i,role]of ['staff','finance','hr'].entries())employees.push((await db.query('INSERT INTO employees(email,employee_no,full_name,department,title,started_on,leave_allowance,base_pay) VALUES ($1,$2,$3,$4,$5,\'2026-01-01\',14,$6) RETURNING id',[person(role).email,'TEST-EMP-0'+(i+1),'TEST Employee '+(i+1),['Operations','Finance','HR'][i],'Test Executive',5000000+i*1000000])).rows[0].id);
 for(const id of employees)for(let day=16;day<=20;day++)await db.query("INSERT INTO attendance VALUES ($1,$2,'present',480)",[id,`2026-11-${day}`]);
 await db.query("INSERT INTO pay_components(name,kind) VALUES ('TEST Travel allowance','earning') ON CONFLICT DO NOTHING");
 const {emptyImportDeclaration,emptyCustomsItem}=load('customs-fields');
 const declaration=emptyImportDeclaration();
 declaration.header={office:'LKCMB',procedure:'IM4',manifest:'TEST-MANIFEST-001',declarationDate:date,packages:'10',importerTin:'TEST-TIN-001',importerName:'TEST Lanka Textile Imports',importerAddress:'Fictional Colombo address',exporterName:'TEST Overseas Textiles',exporterAddress:'Fictional Shanghai address',declarantTin:'TEST-DECL-001',declarantName:'TEST Clearance Agent',exportCountry:'CN',originCountry:'CN',destinationCountry:'LK',vessel:'TEST Ocean Carrier',borderMode:'1',entryOffice:'LKCMB',loadingPlace:'Shanghai',dischargePort:'Colombo',billOfLading:'TEST-BL-001',invoiceNumber:'TEST-COM-001',invoiceDate:date,currency:'USD',invoiceFob:'3500',exchangeRate:'300',deliveryTerms:'FOB',grossMass:'1000'};
 for(const [description,hs,qty,value,gross]of [['Cotton fabric','52081100','100','1250','400'],['Cotton shirts','62046200','50','2250','600']]){const item=emptyCustomsItem();item.fields={description,hsCode:hs,origin:'CN',procedure:'4000',packages:'5',packageType:'CT',grossMass:gross,netMass:String(Number(gross)-20),quantity:qty,unit:'PCS',invoiceFob:value};item.documents=[{code:'Invoice',reference:'TEST-COM-001'}];declaration.items.push(item);}
 const job=await create('job','Sea import textile clearance',{subtype:'Import',party_id:client,shipment:'TEST-BL-001',import_declaration:JSON.stringify(declaration)},'approved',staff,person('approver'));
 const draftJob=await create('job','Air import electronics draft',{subtype:'Import',party_id:client2},'draft',staff);
 await create('job','Import awaiting review',{subtype:'Import',party_id:client,import_declaration:JSON.stringify(declaration)},'submitted',staff);
 const journal=await create('journal','Opening test funds',{line_account:[accounts.get('1010'),accounts.get('1000'),accounts.get('1020'),accounts.get('3000')],line_debit:['200000','50000','10000','0'],line_credit:['0','0','0','260000']});
 await create('transport','Container delivery',{subtype:'Haulage',job_id:job,party_id:supplier,amount:'15000',route:'TEST Colombo port to warehouse',billable:'on'},'approved',staff,person('approver'));
 const invoice=await create('invoice','Clearance service invoice',{job_id:job,party_id:client,charge_description:['Customs clearance service'],charge_amount:['25000']});
 await create('receipt','Part payment from client',{subtype:'Client Invoice Payment',party_id:client,job_id:job,amount:'10000',method:'Bank Transfer',reference:'TEST-BANK-RCT-01',allocation_target:invoice,allocation_amount:'10000'});
 const bill=await create('bill','Supplier handling bill',{job_id:job,party_id:supplier,amount:'12000'});
 await create('voucher','Part payment to supplier',{subtype:'Supplier Bill Payment',party_id:supplier,job_id:job,amount:'5000',method:'Bank Transfer',allocation_target:bill,allocation_amount:'5000'});
 await create('petty_cash','Port parking expense',{subtype:'Expense',job_id:job,amount:'500'});
 const advance=await create('voucher','Staff advance for port visit',{subtype:'Staff Advance / IOU',employee_id:employees[0],amount:'5000',method:'Cash',due_on:'2026-11-28'});
 await create('settlement','Staff advance partial settlement',{employee_id:employees[0],source_id:advance,job_id:job,amount:'2000'});
 await create('voucher','Office expense awaiting approval',{subtype:'Operating Expense',amount:'1500',method:'Cash'},'submitted');
 await create('receipt','Draft client advance',{subtype:'Client Advance',party_id:client,job_id:job,amount:'20000',method:'Bank Transfer'},'draft');
 await create('leave','Annual leave request',{subtype:'Annual',entry_date:'2026-12-01',leave_end:'2026-12-02'},'submitted',staff);
 const components=(await db.query('SELECT id,kind FROM pay_components WHERE active')).rows;
 const payrollForm={entry_date:'2026-11-01',include:employees};
 for(const [i,id]of employees.entries()){payrollForm['base:'+id]=String(50000+i*10000);for(const c of components)payrollForm[`pay:${id}:${c.id}`]=c.kind==='earning'?'2500':c.kind==='statutory'?'4000':'500';}
 await create('payroll','November payroll awaiting approval',payrollForm,'submitted',person('payroll'));
 const statement=(await db.query('INSERT INTO bank_statements(account_id,reference,opening,closing,imported_by,ending_on) VALUES ($1,\'TEST-BANK-NOV-2026\',0,20000000,$2,$3) RETURNING id',[accounts.get('1010'),maker.email,date])).rows[0].id;
 await db.query("INSERT INTO bank_statement_lines(statement_id,transaction_ref,booked_on,description,amount) VALUES ($1,'TEST-OPENING',$2,'TEST opening bank funds',20000000)",[statement,date]);
 const expected=(await db.query('SELECT coalesce(sum(debit-credit),0)::text AS amount FROM posting_lines WHERE account_id=$1',[accounts.get('1020')])).rows[0].amount;
 const cash=(await db.query("INSERT INTO cash_counts(account_id,counted_on,counted,expected,notes,creator) VALUES ($1,$2,$3,$3,'TEST - petty cash count',$4) RETURNING id",[accounts.get('1020'),date,expected,maker.email])).rows[0].id;
 await db.query("INSERT INTO audit_events(actor,action,reason,cash_count_id) VALUES ($1,'Created cash count','TEST sample count',$2)",[maker.email,cash]);
 await db.query("INSERT INTO internal_reminders(entry_id,milestone) VALUES ($1,'TEST advance due')",[advance]);
 await db.query("INSERT INTO reminder_delivery(entry_id,milestone,recipient,subject,body,state,error,requested_by) VALUES ($1,'TEST-preview','demo-client@example.test','TEST payment reminder','TEST ONLY - Invoice balance remains outstanding.','skipped','Test record: delivery intentionally disabled',$2)",[invoice,maker.email]);
 const attachment=randomUUID(),bytes=readFileSync(path.join(root,'artifacts/dashboard-preview.jpg'));
 const uploadDir=path.resolve(process.env.UPLOAD_DIR || path.join(root,'uploads'));await mkdir(uploadDir,{recursive:true});
 await writeFile(path.join(uploadDir,attachment),bytes,{flag:'wx'});
 await db.query('INSERT INTO attachments(id,entry_id,revision_added,filename,media_type,byte_count,added_by) VALUES ($1,$2,1,\'TEST-dashboard-example.jpg\',\'image/jpeg\',$3,$4)',[attachment,draftJob,bytes.length,staff.email]);
 await db.query("INSERT INTO audit_events(entry_id,actor,action,revision,reason) VALUES ($1,$2,'Added attachment',1,'TEST-dashboard-example.jpg')",[draftJob,staff.email]);
 await db.query("INSERT INTO audit_events(actor,action,reason) VALUES ($1,'TEST seed completed v1','Fictional demo data; client reminders paused; no email sent')",[maker.email]);
 }
 const unbalanced=await db.query('SELECT posting_id FROM posting_lines GROUP BY posting_id HAVING sum(debit)<>sum(credit)');
 if(unbalanced.rowCount)throw Error('Ledger balance check failed; demo changes rolled back.');
 await db.query('COMMIT');
 console.log('TEST accounts and connected demo data ready. Passwords saved in test-accounts.credentials.txt. Existing passwords preserved.');
 console.log(JSON.stringify((await db.query("SELECT kind,status,count(*)::int AS records FROM entries WHERE title LIKE 'TEST - %' GROUP BY kind,status ORDER BY kind,status")).rows,null,2));
}catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();await pool.end();}
