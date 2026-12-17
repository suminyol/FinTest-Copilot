import pg from 'pg';

// Return DATE columns as 'YYYY-MM-DD' strings instead of JS Dates, so no
// timezone shifting happens. NUMERIC stays a string (exact) and is converted
// explicitly in the repositories.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export type Queryable = Pick<pg.Pool | pg.PoolClient, 'query'>;

export interface DatabaseHealth {
  /** Resolves when the database answers a trivial query, rejects otherwise. */
  ping(): Promise<void>;
}

export function createPool(connectionString: string): pg.Pool {
  return new pg.Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
}

export function poolHealth(pool: pg.Pool): DatabaseHealth {
  return {
    async ping() {
      await pool.query('SELECT 1');
    },
  };
}

/** Runs fn inside a transaction; commits on success, rolls back on any error. */
export async function withTransaction<T>(
  pool: pg.Pool,
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
