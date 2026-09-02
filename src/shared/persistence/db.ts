import { createPool } from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';

export function createDb(url: string) {
  const pool = createPool(url);
  return drizzle(pool);
}

export type AppDb = ReturnType<typeof createDb>;
