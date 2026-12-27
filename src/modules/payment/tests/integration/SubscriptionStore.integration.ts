/**
 * Real-SQL checks for subscriptions, the parts an end-to-end spec cannot reach through the API:
 * the unique `subscriptionReference` and the idempotent insert (a replayed `checkout.session.completed`), the
 * conditional writes that publish each turn once even when two notices race (`SubscriptionService.sync`,
 * `recordPaymentFailed`, `setFirstPaidChargeIfUnset`), the ownership query joined with `subscriptions`
 * (`PurchaseStore.findProductIdsByPayer`), and what a refund accepted by Stripe leaves of a purchase that a
 * subscription started (`RefundService.refundItems` over the real stores, fake Stripe). Not a unit test.
 * Needs DATABASE_URL pointing at a throwaway database with the migrations applied:
 *   node --import tsx --test "src/**\/tests/integration/**\/*.integration.ts"
 */
import 'reflect-metadata';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, type Pool, type RowDataPacket, type ResultSetHeader } from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import { inArray } from 'drizzle-orm';
import type { AppDb } from '../../../../shared/persistence/db';
import { EventBus } from '../../../../shared/events/EventBus';
import { ChargeStore } from '../../infrastructure/stores/ChargeStore';
import { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import { ChargeEventStore } from '../../infrastructure/stores/ChargeEventStore';
import { ChargeRefundStore } from '../../infrastructure/stores/ChargeRefundStore';
import { PurchaseStore } from '../../infrastructure/stores/PurchaseStore';
import { SubscriptionStore } from '../../infrastructure/stores/SubscriptionStore';
import { ChargeService } from '../../application/services/ChargeService';
import { ChargeEventService } from '../../application/services/ChargeEventService';
import { PurchaseService } from '../../application/services/PurchaseService';
import { RefundService } from '../../application/services/RefundService';
import { SubscriptionService } from '../../application/services/SubscriptionService';
import {
  SUBSCRIPTION_CANCELED, SUBSCRIPTION_ENDED, SUBSCRIPTION_PAYMENT_FAILED,
  type SubscriptionCanceled, type SubscriptionEnded, type SubscriptionPaymentFailed,
} from '../../public';
import { charges } from '../../infrastructure/schemas/charges.generated';
import { subscriptions } from '../../infrastructure/schemas/subscriptions.generated';
import { testCredentials } from '../fixtures/credentials';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (url.includes(':3306')) throw new Error('Refusing to run against port 3306');

const OWNER = 890041;
const OTHER_OWNER = 890042;
const PROVIDER = 890051;
const PRODUCT_A = 890061;
const PRODUCT_B = 890062;
const PRICE = 890071;
const RUN = Date.now().toString(36);

let pool: Pool;
let db: AppDb;
let chargeStore: ChargeStore;
let itemStore: ChargeItemStore;
let purchaseStore: PurchaseStore;
let subscriptionStore: SubscriptionStore;
let bus: EventBus;
let subscriptionService: SubscriptionService;
let refundService: RefundService;
let canceled: SubscriptionCanceled[];
let ended: SubscriptionEnded[];
let failed: SubscriptionPaymentFailed[];
let payerSeq = 890200;
let refSeq = 0;
const chargeIds: number[] = [];

before(() => {
  pool = createPool(url);
  db = drizzle(pool);
  chargeStore = new ChargeStore(db);
  itemStore = new ChargeItemStore(db);
  purchaseStore = new PurchaseStore(db);
  subscriptionStore = new SubscriptionStore(db);
  bus = new EventBus();
  canceled = [];
  ended = [];
  failed = [];
  bus.on<SubscriptionCanceled>(SUBSCRIPTION_CANCELED, (e) => { canceled.push(e); });
  bus.on<SubscriptionEnded>(SUBSCRIPTION_ENDED, (e) => { ended.push(e); });
  bus.on<SubscriptionPaymentFailed>(SUBSCRIPTION_PAYMENT_FAILED, (e) => { failed.push(e); });
  const chargeService = new ChargeService(chargeStore, itemStore);
  const purchaseService = new PurchaseService(purchaseStore, itemStore);
  // `sync` and `recordPaymentFailed` only read the first charge and publish: the other collaborators are not reached.
  subscriptionService = new SubscriptionService(subscriptionStore, chargeService, {} as never, {} as never, purchaseService, {} as never, bus, testCredentials());
  const events = new ChargeEventService(new ChargeEventStore(db));
  const providers = { findById: async () => ({ config: { toJSON: () => ({ secretKey: 'sk_test_fake' }) } }) };
  refundService = new RefundService(chargeService, events, providers as never, purchaseService, itemStore, new ChargeRefundStore(db), bus, testCredentials());
  (refundService as unknown as { stripe: unknown }).stripe = {
    refund: async () => ({ reference: 're_fake' }),
    paymentIntentOfCheckout: async () => null,
  };
});

after(async () => {
  if (chargeIds.length > 0) {
    await pool.query('DELETE FROM charge_refunds WHERE charge_id IN (?)', [chargeIds]);
    await pool.query('DELETE FROM charge_events WHERE charge_id IN (?)', [chargeIds]);
    await pool.query('DELETE FROM charge_items WHERE charge_id IN (?)', [chargeIds]);
    await pool.query('DELETE FROM purchases WHERE charge_id IN (?)', [chargeIds]);
    await db.delete(charges).where(inArray(charges.id, chargeIds));
  }
  await db.delete(subscriptions).where(inArray(subscriptions.ownerId, [OWNER, OTHER_OWNER]));
  await pool.end();
});

const rows = async (sql: string, args: unknown[] = []) => (await pool.query<RowDataPacket[]>(sql, args))[0];

/** A paid first charge of product A with its purchase, as the webhook leaves it. */
async function paidCharge(o: { payerId: number; ownerId?: number; productId?: number; paymentReference?: string; extraProduct?: number }) {
  const owner = o.ownerId ?? OWNER;
  const [res] = await pool.query<ResultSetHeader>(
    `INSERT INTO charges (context_type, context_id, metadata, payer_id, price_id, provider_id, amount, currency_code, status, kind, payment_reference, paid_at, owner_id)
     VALUES ('e2e_other', 1, '{}', ?, ?, ?, ?, 'USD', 'paid', 'checkout', ?, NOW(), ?)`,
    [o.payerId, PRICE, PROVIDER, o.extraProduct ? '14.00' : '10.00', o.paymentReference ?? null, owner],
  );
  chargeIds.push(res.insertId);
  const products = [o.productId ?? PRODUCT_A, ...(o.extraProduct ? [o.extraProduct] : [])];
  const itemIds: number[] = [];
  for (const [i, productId] of products.entries()) {
    const [item] = await pool.query<ResultSetHeader>(
      'INSERT INTO charge_items (charge_id, price_id, product_id, amount, position) VALUES (?, ?, ?, ?, ?)',
      [res.insertId, PRICE, productId, i === 0 ? '10.00' : '4.00', i],
    );
    itemIds.push(item.insertId);
    await pool.query(
      'INSERT INTO purchases (payer_id, product_id, charge_id, price_id, purchase_key, owner_id) VALUES (?, ?, ?, ?, ?, ?)',
      [o.payerId, productId, res.insertId, PRICE, `${res.insertId}:${productId}`, owner],
    );
  }
  return { id: res.insertId, itemIds };
}

async function newSub(o: { payerId?: number; ownerId?: number; status?: string; productId?: number } = {}) {
  const payerId = o.payerId ?? ++payerSeq;
  const owner = o.ownerId ?? OWNER;
  const charge = await paidCharge({ payerId, ownerId: owner, productId: o.productId });
  const reference = `sub_int_${RUN}_${++refSeq}`;
  const sub = await subscriptionStore.create({
    payerId, productId: o.productId ?? PRODUCT_A, priceId: PRICE, providerId: PROVIDER, firstChargeId: charge.id, firstPaidChargeId: null,
    subscriptionReference: reference, status: o.status ?? 'active', currentPeriodEnd: new Date(Date.now() + 86_400_000), cancelAtPeriodEnd: false,
    canceledAt: null, endedAt: null, lastPaymentFailureKey: null, ownerId: owner,
  });
  await pool.query('UPDATE purchases SET subscription_id = ? WHERE charge_id = ?', [sub.id, charge.id]);
  return { sub, charge, reference, payerId };
}

const held = (payerId: number, owner = OWNER) => purchaseStore.findProductIdsByPayer(payerId, owner);
const state = (status: string, cancelAtPeriodEnd = false) => ({ status, currentPeriodEnd: new Date(Date.now() + 86_400_000), cancelAtPeriodEnd });

describe('the subscriptions table', () => {
  it('has a unique subscription reference: a second insert is a duplicate-key error, createIfAbsent returns the first row', async () => {
    const a = await newSub();
    await assert.rejects(
      subscriptionStore.create({
        payerId: a.payerId, productId: PRODUCT_A, priceId: PRICE, providerId: PROVIDER, firstChargeId: a.charge.id, firstPaidChargeId: null,
        subscriptionReference: a.reference, status: 'active', currentPeriodEnd: null, cancelAtPeriodEnd: false, canceledAt: null, endedAt: null,
        lastPaymentFailureKey: null, ownerId: OWNER,
      }),
      (error: unknown) => /Duplicate entry|ER_DUP_ENTRY/i.test(String((error as Error).message) + String((error as { cause?: Error }).cause?.message ?? '')),
    );
    const again = await subscriptionStore.createIfAbsent({
      payerId: a.payerId, productId: PRODUCT_A, priceId: PRICE, providerId: PROVIDER, firstChargeId: a.charge.id, firstPaidChargeId: null,
      subscriptionReference: a.reference, status: 'canceled', currentPeriodEnd: null, cancelAtPeriodEnd: false, canceledAt: null, endedAt: null,
      lastPaymentFailureKey: null, ownerId: OWNER,
    });
    assert.equal(again.created, false);
    assert.equal(again.subscription.id, a.sub.id);
    assert.equal(again.subscription.status, 'active', 'the replay does not overwrite the row');
  });

  it('creates exactly one row when the same subscription is started twice at once', async () => {
    const payerId = ++payerSeq;
    const charge = await paidCharge({ payerId });
    const reference = `sub_int_${RUN}_race`;
    const data = {
      payerId, productId: PRODUCT_A, priceId: PRICE, providerId: PROVIDER, firstChargeId: charge.id, firstPaidChargeId: null,
      subscriptionReference: reference, status: 'trialing', currentPeriodEnd: null, cancelAtPeriodEnd: false, canceledAt: null, endedAt: null,
      lastPaymentFailureKey: null, ownerId: OWNER,
    };
    const results = await Promise.all([1, 2, 3, 4].map(() => subscriptionStore.createIfAbsent(data)));
    assert.equal(results.filter((r) => r.created).length, 1);
    assert.equal(new Set(results.map((r) => r.subscription.id)).size, 1);
    assert.equal((await rows('SELECT id FROM subscriptions WHERE subscription_reference = ?', [reference])).length, 1);
  });

  it('records the first paid charge once', async () => {
    const a = await newSub();
    const other = await paidCharge({ payerId: a.payerId });
    const wins = await Promise.all([a.charge.id, other.id].map((id) => subscriptionStore.setFirstPaidChargeIfUnset(a.sub.id, id)));
    assert.equal(wins.filter(Boolean).length, 1);
    const stored = (await rows('SELECT first_paid_charge_id FROM subscriptions WHERE id = ?', [a.sub.id]))[0].first_paid_charge_id;
    assert.ok([a.charge.id, other.id].includes(stored));
    assert.equal(await subscriptionStore.setFirstPaidChargeIfUnset(a.sub.id, other.id), false);
    assert.equal((await rows('SELECT first_paid_charge_id FROM subscriptions WHERE id = ?', [a.sub.id]))[0].first_paid_charge_id, stored);
  });

  it('remembers a payment failure once per key', async () => {
    const a = await newSub();
    assert.equal(await subscriptionStore.markPaymentFailure(a.sub.id, 'in_1:1'), true);
    assert.equal(await subscriptionStore.markPaymentFailure(a.sub.id, 'in_1:1'), false);
    assert.equal(await subscriptionStore.markPaymentFailure(a.sub.id, 'in_1:2'), true);
    const racing = await Promise.all([1, 2, 3].map(() => subscriptionStore.markPaymentFailure(a.sub.id, 'in_2:1')));
    assert.equal(racing.filter(Boolean).length, 1);
  });
});

describe('SubscriptionService.sync over real SQL: each turn is announced once, whoever races', () => {
  it('publishes `canceled` and `ended` once for five notices of a canceled subscription arriving together', async () => {
    const a = await newSub();
    canceled.length = 0;
    ended.length = 0;
    await Promise.all([1, 2, 3, 4, 5].map(() => subscriptionService.sync(a.reference, state('canceled'))));
    assert.equal(canceled.filter((e) => e.payload.subscriptionId === a.sub.id).length, 1);
    assert.equal(ended.filter((e) => e.payload.subscriptionId === a.sub.id).length, 1);
    const row = (await rows('SELECT status, canceled_at, ended_at FROM subscriptions WHERE id = ?', [a.sub.id]))[0];
    assert.equal(row.status, 'canceled');
    assert.ok(row.canceled_at && row.ended_at);
    // A later replay changes nothing and announces nothing.
    await subscriptionService.sync(a.reference, state('canceled'));
    assert.equal(canceled.filter((e) => e.payload.subscriptionId === a.sub.id).length, 1);
    assert.equal(ended.filter((e) => e.payload.subscriptionId === a.sub.id).length, 1);
  });

  it('cancel at period end then end: `canceled` (at period end) once, then `ended` once; resuming clears the mark with no event', async () => {
    const a = await newSub();
    canceled.length = 0;
    ended.length = 0;
    const mine = <T extends { payload: { subscriptionId: number } }>(list: T[]) => list.filter((e) => e.payload.subscriptionId === a.sub.id);
    await Promise.all([1, 2, 3].map(() => subscriptionService.sync(a.reference, state('active', true))));
    assert.equal(mine(canceled).length, 1);
    assert.equal(mine(canceled)[0].payload.atPeriodEnd, true);
    assert.equal(mine(ended).length, 0);
    await subscriptionService.sync(a.reference, state('active', false));
    assert.equal((await rows('SELECT canceled_at FROM subscriptions WHERE id = ?', [a.sub.id]))[0].canceled_at, null);
    assert.equal(mine(canceled).length, 1);
    await subscriptionService.sync(a.reference, state('active', true));
    await subscriptionService.sync(a.reference, state('canceled', true));
    await subscriptionService.sync(a.reference, state('canceled', true));
    assert.equal(mine(ended).length, 1);
    assert.equal(mine(ended)[0].payload.status, 'canceled');
  });

  it('`unpaid` ends a subscription without canceling it; past_due announces nothing', async () => {
    const a = await newSub();
    canceled.length = 0;
    ended.length = 0;
    await subscriptionService.sync(a.reference, state('past_due'));
    assert.equal(ended.length + canceled.length, 0);
    await subscriptionService.sync(a.reference, state('unpaid'));
    assert.equal(ended.filter((e) => e.payload.subscriptionId === a.sub.id).length, 1);
    assert.equal(canceled.filter((e) => e.payload.subscriptionId === a.sub.id).length, 0);
  });

  it('ignores an unknown subscription and a status it does not know', async () => {
    const a = await newSub();
    assert.equal(await subscriptionService.sync(`sub_int_${RUN}_nobody`, state('canceled')), null);
    assert.equal(await subscriptionService.sync(a.reference, state('paused')), null);
    assert.equal((await rows('SELECT status FROM subscriptions WHERE id = ?', [a.sub.id]))[0].status, 'active');
  });

  it('announces a failed payment once per attempt key, also when the notices race', async () => {
    const a = await newSub();
    failed.length = 0;
    const fail = (attempt: number) => subscriptionService.recordPaymentFailed(a.reference, { invoiceId: 'in_race', attemptCount: attempt, amountCents: 1000, currencyCode: 'USD' });
    await Promise.all([fail(1), fail(1), fail(1)]);
    await fail(1);
    await fail(2);
    const mine = failed.filter((e) => e.payload.subscriptionId === a.sub.id);
    assert.deepEqual(mine.map((e) => e.payload.failureKey), ['in_race:1', 'in_race:2']);
    assert.equal(mine[0].payload.amount, '10.00');
  });
});

describe('PurchaseStore.findProductIdsByPayer joined with subscriptions', () => {
  const cases: [string, boolean][] = [
    ['trialing', true], ['active', true], ['past_due', true], ['canceled', false], ['unpaid', false], ['incomplete_expired', false], ['incomplete', false],
  ];
  for (const [status, access] of cases) {
    it(`a purchase tied to a ${status} subscription ${access ? 'counts' : 'does not count'}`, async () => {
      const a = await newSub({ status });
      assert.deepEqual(await held(a.payerId), access ? [PRODUCT_A] : []);
    });
  }

  it('follows the status as it changes', async () => {
    const a = await newSub({ status: 'trialing' });
    assert.deepEqual(await held(a.payerId), [PRODUCT_A]);
    await subscriptionService.sync(a.reference, state('unpaid'));
    assert.deepEqual(await held(a.payerId), []);
    await subscriptionService.sync(a.reference, state('active'));
    assert.deepEqual(await held(a.payerId), [PRODUCT_A]);
  });

  it('counts a purchase with no subscription, a deleted purchase never, and only this owner\'s', async () => {
    const payerId = ++payerSeq;
    const plain = await paidCharge({ payerId, productId: PRODUCT_B });
    assert.deepEqual(await held(payerId), [PRODUCT_B]);
    assert.deepEqual(await held(payerId, OTHER_OWNER), []);
    await pool.query('UPDATE purchases SET deleted_at = NOW() WHERE charge_id = ?', [plain.id]);
    assert.deepEqual(await held(payerId), []);
    // A canceled subscription of the product and a one-time purchase of it: the one-time one counts.
    const a = await newSub({ payerId, status: 'canceled' });
    assert.deepEqual(await held(payerId), []);
    await paidCharge({ payerId });
    assert.deepEqual(await held(payerId), [PRODUCT_A]);
    void a;
  });

  it('counts the product once when two live subscriptions of it exist', async () => {
    const payerId = ++payerSeq;
    await newSub({ payerId, status: 'active' });
    await newSub({ payerId, status: 'trialing' });
    assert.deepEqual(await held(payerId), [PRODUCT_A]);
  });
});

describe('a refund never revokes what a subscription started (RefundService over real SQL, fake Stripe)', () => {
  it('refunding a charge that holds a subscription and a one-time add-on revokes the add-on only', async () => {
    const payerId = ++payerSeq;
    const charge = await paidCharge({ payerId, paymentReference: `pi_int_${RUN}_a`, extraProduct: PRODUCT_B });
    const reference = `sub_int_${RUN}_refund`;
    const sub = await subscriptionStore.create({
      payerId, productId: PRODUCT_A, priceId: PRICE, providerId: PROVIDER, firstChargeId: charge.id, firstPaidChargeId: charge.id,
      subscriptionReference: reference, status: 'active', currentPeriodEnd: null, cancelAtPeriodEnd: false, canceledAt: null, endedAt: null,
      lastPaymentFailureKey: null, ownerId: OWNER,
    });
    await pool.query('UPDATE purchases SET subscription_id = ? WHERE charge_id = ? AND product_id = ?', [sub.id, charge.id, PRODUCT_A]);
    assert.deepEqual((await held(payerId)).sort(), [PRODUCT_A, PRODUCT_B]);

    await refundService.refundItems(charge.id, charge.itemIds, OWNER);

    const purchases = await rows('SELECT product_id, deleted_at FROM purchases WHERE charge_id = ? ORDER BY product_id', [charge.id]);
    assert.equal(purchases.find((p) => p.product_id === PRODUCT_A)!.deleted_at, null, 'the subscription purchase stands');
    assert.notEqual(purchases.find((p) => p.product_id === PRODUCT_B)!.deleted_at, null, 'the one-time add-on is revoked');
    assert.deepEqual(await held(payerId), [PRODUCT_A]);
    const row = (await rows('SELECT status, canceled_at, ended_at FROM subscriptions WHERE id = ?', [sub.id]))[0];
    assert.deepEqual({ ...row }, { status: 'active', canceled_at: null, ended_at: null });
    assert.equal((await rows('SELECT refund_state FROM charges WHERE id = ?', [charge.id]))[0].refund_state, 'full');
  });
});
