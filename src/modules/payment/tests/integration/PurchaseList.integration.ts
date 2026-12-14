/**
 * Real-SQL checks for your purchases: `PurchaseStore.findListForPayer`, the one query behind the
 * payer's purchases page. It joins `purchases` to `charge_items` (the amount the product's own item paid, even
 * when the charge carries a addon) and to `subscriptions` (state of the subscription that started the purchase).
 * Needs DATABASE_URL pointing at a throwaway database with the migrations applied:
 *   node --import tsx --test "src/**\/tests/integration/**\/*.integration.ts"
 */
import 'reflect-metadata';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, type Pool, type ResultSetHeader } from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import type { AppDb } from '../../../../shared/persistence/db';
import { PurchaseStore } from '../../infrastructure/stores/PurchaseStore';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (url.includes(':3306')) throw new Error('Refusing to run against port 3306');

const OWNER = 893041;
const OTHER_OWNER = 893042;
const PROVIDER = 893051;
const PRODUCT_MAIN = 893061;
const PRODUCT_ADDON = 893062;
const PRODUCT_SUB = 893063;
const PRICE = 893071;
const PAYER = 893201;
const OTHER_PAYER = 893202;

let pool: Pool;
let store: PurchaseStore;
const chargeIds: number[] = [];
const subscriptionIds: number[] = [];

before(() => {
  pool = createPool({ uri: url, timezone: 'Z' });
  store = new PurchaseStore(drizzle(pool) as unknown as AppDb);
});

after(async () => {
  if (chargeIds.length > 0) {
    await pool.query('DELETE FROM purchases WHERE charge_id IN (?)', [chargeIds]);
    await pool.query('DELETE FROM charge_items WHERE charge_id IN (?)', [chargeIds]);
    await pool.query('DELETE FROM charges WHERE id IN (?)', [chargeIds]);
  }
  if (subscriptionIds.length > 0) await pool.query('DELETE FROM subscriptions WHERE id IN (?)', [subscriptionIds]);
  await pool.end();
});

interface Line { productId: number; amount: string | null }

/** A paid charge with one item per line (an `amount` of null: no item at all) and a purchase per line. */
async function buy(o: {
  payerId?: number; ownerId?: number; at: Date; lines: Line[]; deleted?: boolean;
  subscription?: { status: string; cancelAtPeriodEnd?: boolean; endedAt?: Date | null; periodEnd?: Date | null } | 'missing';
}) {
  const payerId = o.payerId ?? PAYER;
  const ownerId = o.ownerId ?? OWNER;
  const [charge] = await pool.query<ResultSetHeader>(
    `INSERT INTO charges (context_type, context_id, metadata, payer_id, price_id, provider_id, amount, currency_code, status, kind, paid_at, owner_id)
     VALUES ('e2e_other', 1, '{}', ?, ?, ?, '20.00', 'USD', 'paid', 'checkout', NOW(), ?)`,
    [payerId, PRICE, PROVIDER, ownerId],
  );
  chargeIds.push(charge.insertId);
  let subscriptionId: number | null = null;
  if (o.subscription === 'missing') {
    subscriptionId = 891999999; // a purchase pointing at a subscription row that does not exist
  } else if (o.subscription) {
    const [sub] = await pool.query<ResultSetHeader>(
      `INSERT INTO subscriptions (payer_id, product_id, price_id, provider_id, first_charge_id, subscription_reference, status, current_period_end,
                                  cancel_at_period_end, ended_at, owner_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        payerId, o.lines[0].productId, PRICE, PROVIDER, charge.insertId, `sub_int34_${charge.insertId}`, o.subscription.status,
        o.subscription.periodEnd === undefined ? new Date('2027-03-01T10:00:00Z') : o.subscription.periodEnd,
        o.subscription.cancelAtPeriodEnd ? 1 : 0, o.subscription.endedAt ?? null, ownerId,
      ],
    );
    subscriptionIds.push(sub.insertId);
    subscriptionId = sub.insertId;
  }
  const purchaseIds: number[] = [];
  for (const [i, line] of o.lines.entries()) {
    if (line.amount !== null) {
      await pool.query('INSERT INTO charge_items (charge_id, price_id, product_id, amount, position) VALUES (?, ?, ?, ?, ?)', [
        charge.insertId, PRICE, line.productId, line.amount, i,
      ]);
    }
    const [purchase] = await pool.query<ResultSetHeader>(
      `INSERT INTO purchases (payer_id, product_id, charge_id, price_id, purchase_key, owner_id, created_at, deleted_at, subscription_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        payerId, line.productId, charge.insertId, PRICE, `${charge.insertId}:${line.productId}`, ownerId, o.at,
        o.deleted ? new Date() : null, i === 0 ? subscriptionId : null,
      ],
    );
    purchaseIds.push(purchase.insertId);
  }
  return { chargeId: charge.insertId, purchaseIds, subscriptionId };
}

describe('PurchaseStore.findListForPayer over real SQL', () => {
  it('returns the amount of the purchase\'s own charge item, not the addon\'s or the charge total, and no subscription for a one-time purchase', async () => {
    const bought = await buy({
      at: new Date('2026-01-01T10:00:00Z'),
      lines: [{ productId: PRODUCT_MAIN, amount: '15.00' }, { productId: PRODUCT_ADDON, amount: '5.00' }],
    });
    const list = await store.findListForPayer(PAYER, OWNER);
    const main = list.find((r) => r.purchaseId === bought.purchaseIds[0])!;
    const addon = list.find((r) => r.purchaseId === bought.purchaseIds[1])!;
    assert.equal(main.amount, '15.00');
    assert.equal(addon.amount, '5.00');
    assert.equal(main.subscription, null);
    assert.equal(main.productId, PRODUCT_MAIN);
    assert.equal(main.priceId, PRICE);
    assert.equal(main.purchasedAt.toISOString(), '2026-01-01T10:00:00.000Z');
  });

  it('joins the subscription: status, period end, cancel flag and end date', async () => {
    const periodEnd = new Date('2027-05-05T05:00:00Z');
    const endedAt = new Date('2026-09-09T09:00:00Z');
    const active = await buy({ at: new Date('2026-02-01T10:00:00Z'), lines: [{ productId: PRODUCT_SUB, amount: '9.00' }], subscription: { status: 'active', periodEnd } });
    const cancelling = await buy({
      at: new Date('2026-02-02T10:00:00Z'), lines: [{ productId: PRODUCT_SUB, amount: '9.00' }], subscription: { status: 'active', cancelAtPeriodEnd: true, periodEnd },
    });
    const ended = await buy({
      at: new Date('2026-02-03T10:00:00Z'), lines: [{ productId: PRODUCT_SUB, amount: '9.00' }], subscription: { status: 'canceled', endedAt, periodEnd: null },
    });
    const list = await store.findListForPayer(PAYER, OWNER);
    const by = (id: number) => list.find((r) => r.purchaseId === id)!;
    assert.deepEqual(by(active.purchaseIds[0]).subscription, {
      id: active.subscriptionId, status: 'active', currentPeriodEnd: periodEnd, cancelAtPeriodEnd: false, endedAt: null,
    });
    assert.equal(by(cancelling.purchaseIds[0]).subscription?.cancelAtPeriodEnd, true);
    assert.deepEqual(by(ended.purchaseIds[0]).subscription, {
      id: ended.subscriptionId, status: 'canceled', currentPeriodEnd: null, cancelAtPeriodEnd: false, endedAt,
    });
  });

  it('lists a purchase whose subscription row is missing as a one-time purchase, and one with no charge item with a null amount', async () => {
    const orphan = await buy({ at: new Date('2026-03-01T10:00:00Z'), lines: [{ productId: PRODUCT_MAIN, amount: '3.00' }], subscription: 'missing' });
    const noItem = await buy({ at: new Date('2026-03-02T10:00:00Z'), lines: [{ productId: PRODUCT_MAIN, amount: null }] });
    const list = await store.findListForPayer(PAYER, OWNER);
    assert.equal(list.find((r) => r.purchaseId === orphan.purchaseIds[0])?.subscription, null);
    assert.equal(list.find((r) => r.purchaseId === noItem.purchaseIds[0])?.amount, null);
  });

  it('leaves out revoked purchases, other owners\' purchases and other payers\' purchases', async () => {
    const revoked = await buy({ at: new Date('2026-04-01T10:00:00Z'), lines: [{ productId: PRODUCT_MAIN, amount: '1.00' }], deleted: true });
    const foreignOwner = await buy({ at: new Date('2026-04-02T10:00:00Z'), ownerId: OTHER_OWNER, lines: [{ productId: PRODUCT_MAIN, amount: '1.00' }] });
    const foreignPayer = await buy({ at: new Date('2026-04-03T10:00:00Z'), payerId: OTHER_PAYER, lines: [{ productId: PRODUCT_MAIN, amount: '1.00' }] });
    const mine = (await store.findListForPayer(PAYER, OWNER)).map((r) => r.purchaseId);
    assert.ok(!mine.includes(revoked.purchaseIds[0]));
    assert.ok(!mine.includes(foreignOwner.purchaseIds[0]));
    assert.ok(!mine.includes(foreignPayer.purchaseIds[0]));
    assert.deepEqual((await store.findListForPayer(OTHER_PAYER, OWNER)).map((r) => r.purchaseId), [foreignPayer.purchaseIds[0]]);
    assert.deepEqual((await store.findListForPayer(PAYER, OTHER_OWNER)).map((r) => r.purchaseId), [foreignOwner.purchaseIds[0]]);
  });

  it('orders newest first, and by id descending for the same instant', async () => {
    const at = new Date('2026-12-01T10:00:00Z');
    const first = await buy({ at, lines: [{ productId: PRODUCT_MAIN, amount: '1.00' }] });
    const second = await buy({ at, lines: [{ productId: PRODUCT_MAIN, amount: '1.00' }] });
    const older = await buy({ at: new Date('2026-11-01T10:00:00Z'), lines: [{ productId: PRODUCT_MAIN, amount: '1.00' }] });
    const ids = (await store.findListForPayer(PAYER, OWNER)).map((r) => r.purchaseId);
    const position = (id: number) => ids.indexOf(id);
    assert.ok(position(second.purchaseIds[0]) < position(first.purchaseIds[0]));
    assert.ok(position(first.purchaseIds[0]) < position(older.purchaseIds[0]));
    const times = (await store.findListForPayer(PAYER, OWNER)).map((r) => r.purchasedAt.getTime());
    assert.deepEqual([...times].sort((x, y) => y - x), times);
  });
});
