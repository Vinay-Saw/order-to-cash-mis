import pg from "pg";

// Dates and numerics come back as plain strings: no timezone shifts, no float rounding.
pg.types.setTypeParser(1082, (v) => v); // date
pg.types.setTypeParser(1700, (v) => v); // numeric
pg.types.setTypeParser(20, (v) => Number(v)); // bigint (counts)

const globalForPool = globalThis;
export const pool =
  globalForPool.__o2cPool ||
  new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 3,
    idleTimeoutMillis: 10_000,
    ssl: process.env.DATABASE_URL?.includes("sslmode=disable") ? false : { rejectUnauthorized: true },
  });
globalForPool.__o2cPool = pool;

export async function query(sql, params = []) {
  const { rows } = await pool.query(sql, params);
  return rows;
}

export async function one(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

/** Run fn(client) in a transaction, tagging every change with the logged-in user for the audit log. */
export async function tx(actorEmail, fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.actor', $1, true)", [actorEmail]);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export const TODAY_SQL = "(now() AT TIME ZONE 'Asia/Kolkata')::date";
