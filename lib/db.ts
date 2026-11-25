import { Pool, types, type PoolClient } from "pg";

types.setTypeParser(1082, value => value);

const cache = globalThis as typeof globalThis & { clearancePool?: Pool };
export const pool = cache.clearancePool ??= new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
});

export async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
