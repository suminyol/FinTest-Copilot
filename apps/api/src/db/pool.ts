import pg from 'pg';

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
