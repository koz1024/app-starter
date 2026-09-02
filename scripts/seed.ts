import 'reflect-metadata';
import * as dotenv from 'dotenv';
dotenv.config();

import { createPool } from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import { eq } from 'drizzle-orm';
import * as bcrypt from 'bcryptjs';
import { users } from '../src/modules/auth/infrastructure/schemas/users';

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');

  const pool = createPool(url);
  const db = drizzle(pool);

  const email = process.env.ADMIN_EMAIL ?? 'admin@example.com';
  const password = process.env.ADMIN_PASSWORD ?? 'admin123456';

  const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existing.length > 0) {
    console.log(`Admin user already exists: ${email}`);
    await pool.end();
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await db.insert(users).values({ email, passwordHash, role: 'admin' });
  console.log(`Admin user created: ${email}`);

  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
