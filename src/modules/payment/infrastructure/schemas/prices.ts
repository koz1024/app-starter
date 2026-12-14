import { mysqlTable, int, varchar, timestamp } from 'drizzle-orm/mysql-core';

export const prices = mysqlTable('prices', {
  id:                   int('id').autoincrement().primaryKey(),
  productId:            int('product_id').notNull(),
  providerId:           int('provider_id').notNull(),
  oldPrice:             varchar('old_price', { length: 255 }),
  pricingType:          varchar('pricing_type', { length: 255 }).notNull().default('REGULAR'),
  currentPrice:         varchar('current_price', { length: 255 }).notNull(),
  expiresAt:            timestamp('expires_at'),
  countdownSeconds:     int('countdown_seconds'),
  regularPrice:         varchar('regular_price', { length: 255 }).notNull(),
  currencyCode:         varchar('currency_code', { length: 3 }).notNull(),
  currencySymbol:       varchar('currency_symbol', { length: 16 }).notNull(),
  billingInterval:      varchar('billing_interval', { length: 8 }),
  billingIntervalCount: int('billing_interval_count'),
  trialDays:            int('trial_days'),
  ownerId:              int('owner_id').notNull(),
  createdAt:            timestamp('created_at').notNull().defaultNow(),
  updatedAt:            timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
  deletedAt:            timestamp('deleted_at'),
});

export type PriceRow = typeof prices.$inferSelect;
export type NewPriceRow = typeof prices.$inferInsert;
