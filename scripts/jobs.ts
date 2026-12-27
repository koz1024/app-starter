import { createPool } from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import { runDeadJobsCli } from '../src/shared/jobs/deadJobsCli';
import { JobStore } from '../src/shared/jobs/infrastructure/stores/JobStore';

try {
  process.loadEnvFile();
} catch {
  // no .env file: the environment is used as it is
}

const url = process.env.DATABASE_URL ?? 'mysql://root:password@localhost:3306/appdb';
const pool = createPool(url);
try {
  const store = new JobStore(drizzle(pool));
  process.exitCode = await runDeadJobsCli(process.argv.slice(2), store, (line) => console.log(line));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
