/**
 * Real-SQL checks for order addon: `ChargeStore.findPendingByContext` and
 * `ChargeItemStore.findByChargeIds`. Not a unit test (`.integration.ts`, so `npm test` stays database-free).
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
import { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import { charges } from '../../infrastructure/schemas/charges.generated';
import { charge_items } from '../../infrastructure/schemas/charge_items.generated';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (url.includes(':3306')) throw new Error('Refusing to run against port 3306');

// Ids far from anything the end-to-end data uses.
const OWNER = 880028;
const CONTEXT = 880280;

let pool: Pool;
let db: AppDb;
const created: number[] = [];

before(() => {
  pool = createPool(url);
  db = drizzle(pool);
});

after(async () => {
  if (created.length > 0) await db.delete(charge_items).where(inArray(charge_items.chargeId, created));
  await db.delete(charges).where(eq(charges.ownerId, OWNER));
  await pool.end();
});

async function insertCharge(contextId: number, status: string, at: Date, extra: { deleted?: boolean; type?: string } = {}): Promise<number> {
  const r = await db.insert(charges).values({
    contextType: extra.type ?? 'order',
    contextId,
    metadata: '{}',
    payerId: 1,
    priceId: 1,
    providerId: 1,
    amount: '9.99',
    currencyCode: 'USD',
    status,
    ownerId: OWNER,
    createdAt: at,
    deletedAt: extra.deleted ? new Date() : null,
  });
  created.push(r[0].insertId);
  return r[0].insertId;
}

async function insertItem(chargeId: number, position: number, priceId: number) {
  await db.insert(charge_items).values({ chargeId, priceId, productId: priceId * 10, amount: '1.00', position });
}

describe('ChargeStore.findPendingByContext', () => {
  const store = () => new ChargeStore(db);
  const t = (seconds: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, seconds));

  it('returns an empty list for a context with no charges', async () => {
    assert.deepEqual(await store().findPendingByContext('order', CONTEXT), []);
  });

  it('returns only the pending, non-deleted charges of that context and type, oldest first', async () => {
    const ctx = CONTEXT + 1;
    const newest = await insertCharge(ctx, 'pending', t(30));
    const oldest = await insertCharge(ctx, 'pending', t(10));
    const middle = await insertCharge(ctx, 'pending', t(20));
    await insertCharge(ctx, 'paid', t(5));
    await insertCharge(ctx, 'failed', t(6));
    await insertCharge(ctx, 'canceled', t(7));
    await insertCharge(ctx, 'pending', t(8), { deleted: true });
    await insertCharge(ctx, 'pending', t(9), { type: 'other_context' });
    await insertCharge(ctx + 1000, 'pending', t(11));

    const found = await store().findPendingByContext('order', ctx);

    assert.deepEqual(found.map((c) => c.id), [oldest, middle, newest]);
    assert.ok(found.every((c) => c.status.toString() === 'pending'));
  });

  it('breaks a tie on the creation time by id', async () => {
    const ctx = CONTEXT + 2;
    const first = await insertCharge(ctx, 'pending', t(40));
    const second = await insertCharge(ctx, 'pending', t(40));
    const third = await insertCharge(ctx, 'pending', t(40));

    assert.deepEqual((await store().findPendingByContext('order', ctx)).map((c) => c.id), [first, second, third]);
  });
});

describe('ChargeItemStore.findByChargeIds', () => {
  const store = () => new ChargeItemStore(db);

  it('returns nothing for an empty list', async () => {
    assert.deepEqual(await store().findByChargeIds([]), []);
  });

  it('returns the items of several charges at once, ordered by charge then position', async () => {
    const at = new Date();
    const a = await insertCharge(CONTEXT + 10, 'pending', at);
    const b = await insertCharge(CONTEXT + 11, 'pending', at);
    const c = await insertCharge(CONTEXT + 12, 'pending', at);
    // Inserted out of order on purpose.
    await insertItem(b, 1, 22);
    await insertItem(a, 1, 12);
    await insertItem(b, 0, 21);
    await insertItem(a, 0, 11);
    await insertItem(c, 0, 31);

    const items = await store().findByChargeIds([b, a]);

    assert.deepEqual(items.map((i) => [i.chargeId, i.position, i.priceId]), [
      [a, 0, 11], [a, 1, 12],
      [b, 0, 21], [b, 1, 22],
    ]);
    assert.equal(items.some((i) => i.chargeId === c), false);
    assert.deepEqual((await store().findByChargeIds([c])).map((i) => i.priceId), [31]);
    assert.deepEqual(await store().findByChargeIds([a + 100000]), []);
  });
});
