/**
 * Real-SQL checks for payment charges. Not a unit test (`.integration.ts`, so `npm test` stays database-free).
 * Needs DATABASE_URL pointing at a throwaway database with the migrations applied:
 *   node --import tsx --test "src/**\/tests/integration/**\/*.integration.ts"
 */
import 'reflect-metadata';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, type Pool } from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import { eq, inArray } from 'drizzle-orm';
import type { AppDb } from '../../../../shared/persistence/db';
import { ChargeStore } from '../../infrastructure/stores/ChargeStore';
import { PriceStore } from '../../infrastructure/stores/PriceStore';
import { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import { ChargeQuery } from '../../application/queries/ChargeQuery';
import { charges } from '../../infrastructure/schemas/charges.generated';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (url.includes(':3306')) throw new Error('Refusing to run against port 3306');

// Ids far from anything the end-to-end data uses.
const OWNER = 880002;
const ORDER_CONTEXT = 880004;

let pool: Pool;
let db: AppDb;

before(() => {
  pool = createPool(url);
  db = drizzle(pool);
});

after(async () => {
  await db.delete(charges).where(eq(charges.ownerId, OWNER));
  await pool.end();
});

describe('ChargeQuery.contextState (real charges)', () => {
  async function insertCharge(contextId: number, status: string, extra: { deleted?: boolean; priceId?: number } = {}): Promise<number> {
    const r = await db.insert(charges).values({
      contextType: 'order',
      contextId,
      metadata: JSON.stringify({ orderId: 1 }),
      payerId: 1,
      priceId: extra.priceId ?? 1,
      providerId: 1,
      amount: '9.99',
      currencyCode: 'USD',
      status,
      ownerId: OWNER,
      deletedAt: extra.deleted ? new Date() : null,
    });
    return r[0].insertId;
  }
  const query = () => new ChargeQuery(new ChargeStore(db), new PriceStore(db), new ChargeItemStore(db));

  it('nothing started for a context with no charges', async () => {
    assert.deepEqual(await query().contextState('order', ORDER_CONTEXT), { started: false, paid: false });
  });

  it('a pending charge, and a superseded pending one beside a newer pending one, is started and unpaid', async () => {
    const ctx = ORDER_CONTEXT + 1;
    await insertCharge(ctx, 'pending', { priceId: 1 });
    await insertCharge(ctx, 'pending', { priceId: 2 });
    assert.deepEqual(await query().contextState('order', ctx), { started: true, paid: false });
  });

  it('a paid charge makes the context paid even when an older pending charge is still there', async () => {
    const ctx = ORDER_CONTEXT + 2;
    await insertCharge(ctx, 'pending', { priceId: 1 });
    await insertCharge(ctx, 'paid', { priceId: 2 });
    assert.deepEqual(await query().contextState('order', ctx), { started: true, paid: true });
  });

  it('canceled and failed charges count as started but not paid; deleted ones do not count at all', async () => {
    const c1 = ORDER_CONTEXT + 3;
    await insertCharge(c1, 'canceled');
    await insertCharge(c1, 'failed');
    assert.deepEqual(await query().contextState('order', c1), { started: true, paid: false });
    const c2 = ORDER_CONTEXT + 4;
    await insertCharge(c2, 'paid', { deleted: true });
    assert.deepEqual(await query().contextState('order', c2), { started: false, paid: false });
  });

  it('is scoped to the context type', async () => {
    const ctx = ORDER_CONTEXT + 5;
    await insertCharge(ctx, 'paid');
    assert.deepEqual(await query().contextState('something_else', ctx), { started: false, paid: false });
  });

  it('cleans up', async () => {
    const left = await db.select({ id: charges.id }).from(charges).where(eq(charges.ownerId, OWNER));
    assert.ok(left.length > 0);
    await db.delete(charges).where(inArray(charges.id, left.map((l) => l.id)));
  });
});
