import type { Config } from 'drizzle-kit';

export default {
  schema: './src/modules/**/infrastructure/schemas/*.ts',
  out: './drizzle',
  dialect: 'mysql',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'mysql://root:password@localhost:3306/appdb',
  },
} satisfies Config;
