import { readdir, readFile } from 'node:fs/promises';
import { Pool } from 'pg';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const client = await pool.connect();

try {
  await client.query('SELECT pg_advisory_lock(21348152)');
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
  const directory = new URL('../db/', import.meta.url);
  for (const name of (await readdir(directory)).filter(file => file.endsWith('.sql')).sort()) {
    const applied = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name]);
    if (applied.rowCount) continue;
    await client.query('BEGIN');
    try {
      await client.query(await readFile(new URL(name, directory), 'utf8'));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
      await client.query('COMMIT');
      console.log(`Applied ${name}`);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }
  const admin = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  if (admin) {
    await client.query(
      "INSERT INTO members (email, name, roles) VALUES ($1, 'Administrator', ARRAY['staff','admin']) ON CONFLICT DO NOTHING", [admin]
    );
  }
} finally {
  client.release();
  await pool.end();
}
