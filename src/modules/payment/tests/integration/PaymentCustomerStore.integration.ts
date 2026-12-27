/**
 * Real-SQL checks for one-click charges: `PaymentCustomerStore` (the unique `customerKey`, the card
 * update, the owner lookup) and the `charges.kind` default. Not a unit test (`.integration.ts`).
 * Needs DATABASE_URL pointing at a throwaway database with the migrations applied:
 *   node --import tsx --test "src/**\/tests/integration/**\/*.integration.ts"
 */
import 'reflect-metadata';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, type Pool } from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import { eq } from 'drizzle-orm';
import type { AppDb } from '../../../../shared/persistence/db';
import { PaymentCustomerStore } from '../../infrastructure/stores/PaymentCustomerStore';
import { payment_customers } from '../../infrastructure/schemas/payment_customers.generated';
import { charges } from '../../infrastructure/schemas/charges.generated';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (url.includes(':3306')) throw new Error('Refusing to run against port 3306');

const OWNER = 880031;
const OTHER_OWNER = 880032;

let pool: Pool;
let db: AppDb;
let store: PaymentCustomerStore;

before(() => {
  pool = createPool(url);
  db = drizzle(pool);
  store = new PaymentCustomerStore(db);
});

after(async () => {
  await db.delete(payment_customers).where(eq(payment_customers.ownerId, OWNER));
  await db.delete(payment_customers).where(eq(payment_customers.ownerId, OTHER_OWNER));
  await db.delete(charges).where(eq(charges.ownerId, OWNER));
  await pool.end();
});

const row = (providerId: number, payerId: number, reference: string, ownerId = OWNER) => ({
  payerId,
  providerId,
  customerKey: `${providerId}:${payerId}`,
  customerReference: reference,
  paymentMethodReference: null,
  cardBrand: null,
  cardLast4: null,
  ownerId,
});

describe('PaymentCustomerStore (real SQL)', () => {
  it('insertIgnore: one customer per (provider, payer), however many race to create it', async () => {
    const racing = Array.from({ length: 8 }, (_, i) => row(880001, 880101, `cus_race_${i}`));
    await Promise.all(racing.map((r) => store.insertIgnore(r)));
    const rows = await db.select().from(payment_customers).where(eq(payment_customers.customerKey, '880001:880101'));
    assert.equal(rows.length, 1);
    assert.match(rows[0].customerReference, /^cus_race_/);
    // A later insert changes nothing, and does not throw.
    await store.insertIgnore(row(880001, 880101, 'cus_late'));
    assert.equal((await store.findByKey(880001, 880101))?.customerReference, rows[0].customerReference);
  });

  it('findByKey: per provider; another provider is another customer', async () => {
    await store.insertIgnore(row(880001, 880102, 'cus_a'));
    await store.insertIgnore(row(880002, 880102, 'cus_b'));
    assert.equal((await store.findByKey(880001, 880102))?.customerReference, 'cus_a');
    assert.equal((await store.findByKey(880002, 880102))?.customerReference, 'cus_b');
    assert.equal(await store.findByKey(880003, 880102), null);
  });

  it('updateCard stores the card; findLatestForOwner is the newest of that owner, soft-deleted rows ignored', async () => {
    await store.insertIgnore(row(880001, 880103, 'cus_old'));
    await store.insertIgnore(row(880002, 880103, 'cus_new'));
    await store.insertIgnore(row(880004, 880103, 'cus_foreign', OTHER_OWNER));
    const old = await store.findByKey(880001, 880103);
    await store.updateCard(old!.id, { paymentMethodReference: 'pm_1', cardBrand: 'visa', cardLast4: '4242' });
    assert.deepEqual(
      (({ paymentMethodReference, cardBrand, cardLast4 }) => ({ paymentMethodReference, cardBrand, cardLast4 }))((await store.findByKey(880001, 880103))!),
      { paymentMethodReference: 'pm_1', cardBrand: 'visa', cardLast4: '4242' },
    );
    assert.equal((await store.findLatestForOwner(880103, OWNER))?.customerReference, 'cus_new');
    assert.equal((await store.findLatestForOwner(880103, OTHER_OWNER))?.customerReference, 'cus_foreign');
    assert.equal(await store.findLatestForOwner(880103, 999999), null);

    const newest = await store.findByKey(880002, 880103);
    await db.update(payment_customers).set({ deletedAt: new Date() }).where(eq(payment_customers.id, newest!.id));
    assert.equal(await store.findByKey(880002, 880103), null, 'a deleted customer is not found');
    assert.equal((await store.findLatestForOwner(880103, OWNER))?.customerReference, 'cus_old');
  });
});

describe('charges.kind (real SQL)', () => {
  it('a charge inserted without a kind is a `checkout` charge (the migration default)', async () => {
    const r = await db.insert(charges).values({
      contextType: 'order', contextId: 880301, metadata: '{}', payerId: 1, priceId: 1, providerId: 1,
      amount: '1.00', currencyCode: 'USD', ownerId: OWNER,
    });
    const [stored] = await db.select().from(charges).where(eq(charges.id, r[0].insertId));
    assert.equal(stored.kind, 'checkout');
    assert.equal(stored.status, 'pending');
  });

  it('the raw column default is `checkout` (rows made by SQL that does not name the column)', async () => {
    const [res] = (await pool.query(
      `INSERT INTO charges (context_type, context_id, metadata, payer_id, price_id, provider_id, amount, currency_code, owner_id)
       VALUES ('order', 880302, '{}', 1, 1, 1, '1.00', 'USD', ?)`, [OWNER],
    )) as [{ insertId: number }, unknown];
    const [[stored]] = (await pool.query('SELECT kind FROM charges WHERE id = ?', [res.insertId])) as [{ kind: string }[], unknown];
    assert.equal(stored.kind, 'checkout');
  });
});
