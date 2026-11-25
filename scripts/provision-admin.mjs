import { randomBytes, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { hashPassword } from 'better-auth/crypto';
import { Pool } from 'pg';
const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
if (!email || !process.env.ADMIN_CREDENTIAL_FILE) throw new Error('Set administrator email and credential file path.');
const password = randomBytes(24).toString('base64url');
const hash = await hashPassword(password);
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const client = await pool.connect();
try {
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(21348153)');
  const existing = await client.query('SELECT id FROM "user" WHERE email=$1', [email]);
  const userId = existing.rows[0]?.id || randomUUID();
  const credential = await client.query("SELECT id FROM account WHERE \"userId\"=$1 AND \"providerId\"='credential'", [userId]);
  if (credential.rowCount) throw new Error('This user already has a password. Existing credentials were preserved.');
  await client.query("INSERT INTO members(email,name,roles) VALUES ($1,'Administrator',ARRAY['staff','admin','approver','finance','finance_approver','hr','hr_approver','payroll','payroll_approver']) ON CONFLICT(email) DO UPDATE SET roles=excluded.roles,active=true", [email]);
  if (!existing.rowCount) await client.query('INSERT INTO "user"(id,name,email,"emailVerified") VALUES ($1,$2,$3,true)', [userId,'Administrator',email]);
  await client.query('INSERT INTO account(id,"accountId","providerId","userId",password) VALUES ($1,$2,$3,$2,$4)', [randomUUID(),userId,'credential',hash]);
  await writeFile(process.env.ADMIN_CREDENTIAL_FILE, 'Login email: '+email+'\nInitial password: '+password+'\n', {flag:'wx',mode:0o600});
  await client.query('COMMIT');
  console.log('Administrator provisioned. Initial credentials saved locally.');
} catch(error) { await client.query('ROLLBACK'); throw error; }
finally { client.release(); await pool.end(); }
