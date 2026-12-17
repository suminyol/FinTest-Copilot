/* eslint-disable no-console -- this CLI reports its measurements on stdout */
/**
 * Read-only connection probe: measures how far the database is from this machine.
 *
 *   npm run db:probe              (DATABASE_URL)
 *   npm run db:probe -- --test    (TEST_DATABASE_URL)
 *
 * Runs only SELECT statements. Prints no connection string, user or password.
 * Useful with a hosted database (for example Supabase), where every query pays a
 * network round trip and test timings scale with it.
 */
import { TLSSocket } from 'node:tls';
import pg from 'pg';

const useTest = process.argv.includes('--test');
const name = useTest ? 'TEST_DATABASE_URL' : 'DATABASE_URL';
const url = process.env[name];
if (!url) {
  console.error(`${name} is not set (see .env.example)`);
  process.exit(2);
}

const ms = (start: number) => Math.round(performance.now() - start);
const SAMPLES = 10;

async function main() {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 30_000 });
  let start = performance.now();
  await client.connect();
  const connectMs = ms(start);
  try {
    // pg keeps the socket on client.connection.stream; it is a TLSSocket when SSL is in use.
    const stream = (client as unknown as { connection: { stream: unknown } }).connection.stream;
    const tls = stream instanceof TLSSocket ? (stream.getProtocol() ?? 'yes') : 'no';

    const info = await client.query<{ db: string; version: string }>(
      "SELECT current_database() AS db, current_setting('server_version') AS version",
    );
    const samples: number[] = [];
    for (let i = 0; i < SAMPLES; i += 1) {
      start = performance.now();
      await client.query('SELECT 1');
      samples.push(ms(start));
    }
    samples.sort((a, b) => a - b);
    const median = samples[Math.floor(SAMPLES / 2)]!;

    console.log(`variable:        ${name}`);
    console.log(`database:        ${info.rows[0]!.db}`);
    console.log(`server version:  ${info.rows[0]!.version}`);
    console.log(`TLS:             ${tls}`);
    console.log(`connect:         ${connectMs} ms`);
    console.log(
      `query round trip: median ${median} ms (min ${samples[0]}, max ${samples.at(-1)}) over ${SAMPLES} queries`,
    );
    if (median >= 100) {
      console.log(
        'note: every query pays this round trip; integration tests make many sequential queries,\n' +
          '      so expect each test to take seconds rather than milliseconds against this database.',
      );
    }
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  // Error messages from pg do not contain the password; print only the message and code.
  const e = err as { message?: string; code?: string };
  console.error(`Probe failed: ${e.code ? `${e.code} ` : ''}${e.message ?? String(err)}`);
  process.exit(1);
});
