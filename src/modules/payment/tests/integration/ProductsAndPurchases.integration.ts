/**
 * Real-SQL checks for products and purchases. Not a unit test (`.integration.ts`, so `npm test` stays database-free).
 * Needs DATABASE_URL pointing at a throwaway database with the migrations applied:
 *   node --import tsx --test "src/**\/tests/integration/**\/*.integration.ts"
 * The migration itself (0022 on a populated database) is checked by hand; see the tester's report.
 */
import 'reflect-metadata';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, type Pool } from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import { eq } from 'drizzle-orm';
import type { AppDb } from '../../../../shared/persistence/db';
import { ChargeStore } from '../../infrastructure/stores/ChargeStore';
import { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import { PriceStore } from '../../infrastructure/stores/PriceStore';
import { ProductStore } from '../../infrastructure/stores/ProductStore';
import { PurchaseStore } from '../../infrastructure/stores/PurchaseStore';
import { charges } from '../../infrastructure/schemas/charges.generated';
import { charge_items } from '../../infrastructure/schemas/charge_items.generated';
import { prices } from '../../infrastructure/schemas/prices.generated';
import { products } from '../../infrastructure/schemas/products.generated';
import { purchases } from '../../infrastructure/schemas/purchases.generated';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (url.includes(':3306')) throw new Error('Refusing to run against port 3306');

// Ids far from anything the end-to-end data uses.
const OWNER = 880026;
const OTHER_OWNER = 880027;
const PAYER = 880028;
const CONTEXT_BASE = 880100;

let pool: Pool;
let db: AppDb;
let chargeStore: ChargeStore;
let chargeItemStore: ChargeItemStore;
let priceStore: PriceStore;
let productStore: ProductStore;
let purchaseStore: PurchaseStore;

before(() => {
  pool = createPool(url);
  db = drizzle(pool);
  chargeStore = new ChargeStore(db);
  chargeItemStore = new ChargeItemStore(db);
  priceStore = new PriceStore(db);
  productStore = new ProductStore(db);
  purchaseStore = new PurchaseStore(db);
});

after(async () => {
  for (const owner of [OWNER, OTHER_OWNER]) {
    const mine = await db.select({ id: charges.id }).from(charges).where(eq(charges.ownerId, owner));
    for (const c of mine) await db.delete(charge_items).where(eq(charge_items.chargeId, c.id));
    await db.delete(charges).where(eq(charges.ownerId, owner));
    await db.delete(purchases).where(eq(purchases.ownerId, owner));
    await db.delete(prices).where(eq(prices.ownerId, owner));
    await db.delete(products).where(eq(products.ownerId, owner));
  }
  await pool.end();
});

const chargeRow = (contextId: number, priceId = 1) => ({
  contextType: 'order',
  contextId,
  metadata: '{}',
  payerId: PAYER,
  priceId,
  providerId: 1,
  amount: '9.00',
  currencyCode: 'USD',
  status: 'pending',
  ownerId: OWNER,
});

describe('PurchaseStore.insertIgnore (real unique key)', () => {
  const row = (purchaseKey: string, over: Partial<typeof purchases.$inferInsert> = {}) => ({
    payerId: PAYER, productId: 1, chargeId: 880001, priceId: 1, purchaseKey, ownerId: OWNER, ...over,
  });

  it('a second insert of the same purchaseKey is swallowed and stores one row', async () => {
    await purchaseStore.insertIgnore(row('880001:1'));
    await purchaseStore.insertIgnore(row('880001:1'));
    const rows = await db.select().from(purchases).where(eq(purchases.chargeId, 880001));
    assert.equal(rows.length, 1);
  });

  it('a different key (another product on the same charge) is stored', async () => {
    await purchaseStore.insertIgnore(row('880001:2', { productId: 2 }));
    const found = await purchaseStore.findByChargeId(880001);
    assert.deepEqual(found.map((p) => p.productId).sort(), [1, 2]);
  });

  it('rethrows an error that is not a duplicate key', async () => {
    await assert.rejects(() => purchaseStore.insertIgnore(row('x'.repeat(70), { chargeId: 880002 })));
    assert.equal((await purchaseStore.findByChargeId(880002)).length, 0);
  });

  it('findProductIdsByPayer is distinct, scoped to the owner, and ignores soft-deleted purchases', async () => {
    await purchaseStore.insertIgnore(row('880003:3', { chargeId: 880003, productId: 3 }));
    await purchaseStore.insertIgnore(row('880004:3', { chargeId: 880004, productId: 3 }));
    await purchaseStore.insertIgnore(row('880005:4', { chargeId: 880005, productId: 4, ownerId: OTHER_OWNER }));
    await purchaseStore.insertIgnore(row('880006:5', { chargeId: 880006, productId: 5 }));
    await db.update(purchases).set({ deletedAt: new Date() }).where(eq(purchases.purchaseKey, '880006:5'));
    const ids = (await purchaseStore.findProductIdsByPayer(PAYER, OWNER)).sort();
    assert.deepEqual(ids, [1, 2, 3]);
    assert.deepEqual(await purchaseStore.findProductIdsByPayer(PAYER, OTHER_OWNER), [4]);
  });
});

describe('ChargeStore.createWithItems (one transaction)', () => {
  it('stores the charge and its items, in position order', async () => {
    const charge = await chargeStore.createWithItems(chargeRow(CONTEXT_BASE + 1), [
      { priceId: 1, productId: 1, amount: '9.00', position: 1 },
      { priceId: 2, productId: 2, amount: '3.00', position: 0 },
    ]);
    const items = await chargeItemStore.findByChargeId(charge.id);
    assert.deepEqual(items.map((i) => i.productId), [2, 1]);
  });

  it('rolls the charge back when an item insert fails', async () => {
    const contextId = CONTEXT_BASE + 2;
    await assert.rejects(() => chargeStore.createWithItems(chargeRow(contextId), [
      { priceId: 1, productId: 1, amount: '9.00', position: 0 },
      { priceId: 1, productId: 1, amount: 'x'.repeat(300), position: 1 },
    ]));
    assert.deepEqual(await chargeStore.findByContext('order', contextId), []);
    // The first item was inserted before the failure: it must be gone too, not left without a charge.
    const [orphans] = await pool.query('SELECT ci.id FROM charge_items ci LEFT JOIN charges c ON c.id = ci.charge_id WHERE c.id IS NULL');
    assert.deepEqual(orphans, []);
  });
});

describe('PriceStore.countByProductId and ProductStore.findByOwnerAndKey ignore soft-deleted rows', () => {
  const priceRow = (productId: number, deletedAt: Date | null = null) => ({
    productId, providerId: 1, currentPrice: '1.00', regularPrice: '1.00', currencyCode: 'USD', currencySymbol: '$',
    ownerId: OWNER, deletedAt,
  });

  it('counts only non-deleted prices', async () => {
    const product = await productStore.create({ key: 'count_me', name: 'Count me', ownerId: OWNER });
    assert.equal(await priceStore.countByProductId(product.id), 0);
    await db.insert(prices).values(priceRow(product.id));
    await db.insert(prices).values(priceRow(product.id));
    await db.insert(prices).values(priceRow(product.id, new Date()));
    assert.equal(await priceStore.countByProductId(product.id), 2);
    assert.equal((await priceStore.findByProductId(product.id)).length, 2);
  });

  it('finds a product by owner and key, not a soft-deleted one or another owner’s', async () => {
    const product = await productStore.create({ key: 'find_me', name: 'Find me', ownerId: OWNER });
    assert.equal((await productStore.findByOwnerAndKey(OWNER, 'find_me'))?.id, product.id);
    assert.equal(await productStore.findByOwnerAndKey(OTHER_OWNER, 'find_me'), null);
    await productStore.softDelete(product.id);
    assert.equal(await productStore.findByOwnerAndKey(OWNER, 'find_me'), null);
  });
});
