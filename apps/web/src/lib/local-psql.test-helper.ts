/** Test-only: SQL against the local Docker Supabase. */
import { execFileSync } from 'node:child_process';

/** Override to test an unmerged migration on a separate local stack. */
const CONTAINER = process.env.MESA_TEST_DB_CONTAINER ?? 'supabase_db_restaurant-ordering';

/** Runs the script and returns its output rows; any SQL error throws. */
export function localPsql(sql: string): string[] {
  return execFileSync(
    'docker',
    ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1'],
    { input: sql, maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'pipe'] },
  )
    .toString()
    .trim()
    .split('\n');
}

/** A value as a jsonb literal; null stays SQL null. */
export function sqlJson(value: unknown): string {
  return value == null ? 'null' : `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
}
