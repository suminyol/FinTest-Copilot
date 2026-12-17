import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { runner } from 'node-pg-migrate';

const MIGRATIONS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../migrations',
);

export async function runMigrations(
  databaseUrl: string,
  direction: 'up' | 'down' = 'up',
  count?: number,
  log: (msg: string) => void = () => {},
): Promise<string[]> {
  const applied = await runner({
    databaseUrl,
    dir: MIGRATIONS_DIR,
    direction,
    ...(count !== undefined ? { count } : {}),
    migrationsTable: 'pgmigrations',
    checkOrder: true,
    log,
  });
  return applied.map((m) => m.name);
}

// CLI: tsx src/db/migrate.ts [up|down] [count]
const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const direction = process.argv[2] === 'down' ? 'down' : 'up';
  const countArg = process.argv[3];
  // Default: "up" applies all pending, "down" rolls back one.
  const count = countArg ? Number(countArg) : direction === 'down' ? 1 : undefined;
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set');
    process.exit(1);
  }
  runMigrations(url, direction, count, (msg) => console.error(msg))
    .then((names) => {
      console.error(
        names.length
          ? `${direction}: ${names.join(', ')}`
          : `${direction}: nothing to do, database is current`,
      );
    })
    .catch((err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
