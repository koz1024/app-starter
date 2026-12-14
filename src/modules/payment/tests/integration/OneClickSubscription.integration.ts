/**
 * Real-SQL checks for one-click subscriptions, the parts an end-to-end spec cannot reach because the
 * verification environment has no valid Stripe key: the unique `refKey` of `product_provider_refs` and
 * `ProductProviderRefService.ensure` losing an insert race, and `SubscriptionService.adoptFromWebhook` over the real
 * stores with a fake gateway (the subscription recorded once, the product's purchase tied to it, the start announced
 * once even when the direct path and the webhook run together, and the retry of a notice whose first attempt failed).
 * Not a unit test. Needs DATABASE_URL pointing at a throwaway database with the migrations applied:
 *   node --import tsx --test "src/**\/tests/integration/**\/*.integration.ts"
 */
import 'reflect-metadata';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, type Pool, type RowDataPacket, type ResultSetHeader } from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import type { AppDb } from '../../../../shared/persistence/db';
import { EventBus } from '../../../../shared/events/EventBus';
import { ChargeStore } from '../../infrastructure/stores/ChargeStore';
import { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import { ChargeEventStore } from '../../infrastructure/stores/ChargeEventStore';
import { PurchaseStore } from '../../infrastructure/stores/PurchaseStore';
import { SubscriptionStore } from '../../infrastructure/stores/SubscriptionStore';
import { ProductProviderRefStore } from '../../infrastructure/stores/ProductProviderRefStore';
import { ChargeService } from '../../application/services/ChargeService';
import { ChargeEventService } from '../../application/services/ChargeEventService';
import { ChargeSettlementService } from '../../application/services/ChargeSettlementService';
import { PurchaseService } from '../../application/services/PurchaseService';
import { ProductProviderRefService } from '../../application/services/ProductProviderRefService';
import { SubscriptionService } from '../../application/services/SubscriptionService';
import { ProductProviderRef } from '../../domain/models/ProductProviderRef';
import { SUBSCRIPTION_STARTED, type SubscriptionStarted } from '../../public';
import { testCredentials } from '../fixtures/credentials';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (url.includes(':3306')) throw new Error('Refusing to run against port 3306');

const OWNER = 891041;
const PROVIDER = 891051;
const OTHER_PROVIDER = 891052;
const PRODUCT = 891061;
const PRICE = 891071;
const RUN = Date.now().toString(36);

let pool: Pool;
let db: AppDb;
let bus: EventBus;
let started: SubscriptionStarted[];
let refStore: ProductProviderRefStore;
let subscriptionStore: SubscriptionStore;
let subscriptionService: SubscriptionService;
let remote: { calls: number; failNext: number };
let payerSeq = 891200;
let seq = 0;
const chargeIds: number[] = [];
const productIds: number[] = [];

const provider = (id: number) => ({ id, type: { toString: () => 'Stripe' }, config: { toJSON: () => ({ secretKey: 'sk_test_fake' }) } });
const rows = async (sql: string, args: unknown[] = []) => (await pool.query<RowDataPacket[]>(sql, args))[0];

before(() => {
  pool = createPool(url);
  db = drizzle(pool);
  bus = new EventBus();
  started = [];
  bus.on<SubscriptionStarted>(SUBSCRIPTION_STARTED, (e) => { started.push(e); });
  refStore = new ProductProviderRefStore(db);
  subscriptionStore = new SubscriptionStore(db);
  const chargeService = new ChargeService(new ChargeStore(db), new ChargeItemStore(db));
  const purchaseService = new PurchaseService(new PurchaseStore(db), new ChargeItemStore(db));
  const settlement = new ChargeSettlementService(chargeService, new ChargeEventService(new ChargeEventStore(db)), purchaseService, bus);
  const providers = { findById: async (id: number) => provider(id) };
  subscriptionService = new SubscriptionService(subscriptionStore, chargeService, settlement, providers as never, purchaseService, { rememberCardFromSubscription: async () => undefined } as never, bus, testCredentials());
  remote = { calls: 0, failNext: 0 };
  (subscriptionService as unknown as { stripe: unknown }).stripe = {
    retrieveSubscription: async () => {
      remote.calls++;
      if (remote.failNext > 0) {
        remote.failNext--;
        throw new Error('Stripe is unreachable');
      }
      return {
        status: 'active', currentPeriodEnd: new Date(Date.now() + 86_400_000), cancelAtPeriodEnd: false,
        paymentMethod: null, latestPaymentIntent: `pi_int_${RUN}_${seq}`,
      };
    },
  };
});

after(async () => {
  if (chargeIds.length > 0) {
    await pool.query('DELETE FROM charge_events WHERE charge_id IN (?)', [chargeIds]);
    await pool.query('DELETE FROM charge_items WHERE charge_id IN (?)', [chargeIds]);
    await pool.query('DELETE FROM purchases WHERE charge_id IN (?)', [chargeIds]);
    await pool.query('DELETE FROM subscriptions WHERE first_charge_id IN (?)', [chargeIds]);
    await pool.query('DELETE FROM charges WHERE id IN (?)', [chargeIds]);
  }
  if (productIds.length > 0) await pool.query('DELETE FROM product_provider_refs WHERE product_id IN (?)', [productIds]);
  await pool.end();
});

/** A pending one-click charge of the product, as `OneClickChargeService` records it before asking the provider. */
async function pendingCharge(o: { kind?: string; status?: string; providerId?: number } = {}) {
  const payerId = ++payerSeq;
  const [res] = await pool.query<ResultSetHeader>(
    `INSERT INTO charges (context_type, context_id, metadata, payer_id, price_id, provider_id, amount, currency_code, status, kind, owner_id)
     VALUES ('e2e_other', 1, '{}', ?, ?, ?, '10.00', 'USD', ?, ?, ?)`,
    [payerId, PRICE, o.providerId ?? PROVIDER, o.status ?? 'pending', o.kind ?? 'off_session', OWNER],
  );
  chargeIds.push(res.insertId);
  await pool.query('INSERT INTO charge_items (charge_id, price_id, product_id, amount, position) VALUES (?, ?, ?, ?, 0)', [res.insertId, PRICE, PRODUCT, '10.00']);
  return { id: res.insertId, payerId };
}
const subOf = (ref: string) => rows('SELECT * FROM subscriptions WHERE subscription_reference = ?', [ref]);
const newRef = () => `sub_int_${RUN}_${++seq}`;

describe('product_provider_refs', () => {
  const product = (id: number) => ({ id, name: `Product ${id}`, description: null, ownerId: OWNER });

  it('has a unique refKey: a second insert of the same (provider, product) is a duplicate-key error, insertIgnore keeps the first', async () => {
    const id = PRODUCT + 100;
    productIds.push(id);
    const row = { productId: id, providerId: PROVIDER, refKey: ProductProviderRef.keyFor(PROVIDER, id), productReference: 'prod_first', ownerId: OWNER };
    await refStore.insertIgnore(row);
    await refStore.insertIgnore({ ...row, productReference: 'prod_second' });
    assert.equal((await rows('SELECT id FROM product_provider_refs WHERE product_id = ?', [id])).length, 1);
    assert.equal((await refStore.findByKey(PROVIDER, id))?.productReference, 'prod_first');
    await assert.rejects(
      pool.query('INSERT INTO product_provider_refs (product_id, provider_id, ref_key, product_reference, owner_id) VALUES (?, ?, ?, ?, ?)',
        [id, PROVIDER, row.refKey, 'prod_third', OWNER]),
      /Duplicate entry/i,
    );
    // The same product at another provider is another row.
    assert.equal(await refStore.findByKey(OTHER_PROVIDER, id), null);
  });

  it('ensure reuses the stored reference and asks the provider once', async () => {
    const id = PRODUCT + 101;
    productIds.push(id);
    let created = 0;
    const service = new ProductProviderRefService(refStore, testCredentials());
    (service as unknown as { stripe: unknown }).stripe = { createProduct: async () => `prod_${++created}` };
    assert.equal(await service.ensure(product(id) as never, provider(PROVIDER) as never), 'prod_1');
    assert.equal(await service.ensure(product(id) as never, provider(PROVIDER) as never), 'prod_1');
    assert.equal(created, 1);
  });

  it('ensure losing the insert race answers with the winner\'s reference, and stores one row', async () => {
    const id = PRODUCT + 102;
    productIds.push(id);
    let entered = 0;
    let release!: () => void;
    const both = new Promise<void>((resolve) => { release = resolve; });
    const make = (reference: string) => {
      const service = new ProductProviderRefService(refStore, testCredentials());
      (service as unknown as { stripe: unknown }).stripe = {
        // Both calls are past the "no reference yet" read before either inserts.
        createProduct: async () => {
          if (++entered === 2) release();
          await both;
          return reference;
        },
      };
      return service;
    };
    const answers = await Promise.all([
      make('prod_a').ensure(product(id) as never, provider(PROVIDER) as never),
      make('prod_b').ensure(product(id) as never, provider(PROVIDER) as never),
    ]);
    assert.equal(answers[0], answers[1], 'both callers use the same reference');
    assert.equal((await rows('SELECT id FROM product_provider_refs WHERE product_id = ?', [id])).length, 1);
    assert.equal((await refStore.findByKey(PROVIDER, id))?.productReference, answers[0]);
  });
});

describe('SubscriptionService.adoptFromWebhook over the real stores', () => {
  it('adopts an unknown subscription naming a pending off-session charge: the charge is paid, the subscription and the purchase are recorded, the start is announced once', async () => {
    const charge = await pendingCharge();
    const ref = newRef();
    const before = started.length;
    const adopted = await subscriptionService.adoptFromWebhook({ id: ref, metadata: { chargeId: String(charge.id) } }, PROVIDER);
    assert.ok(adopted);
    assert.equal((await rows('SELECT status, provider_reference FROM charges WHERE id = ?', [charge.id]))[0].status, 'paid');
    const sub = (await subOf(ref))[0];
    assert.equal(sub.payer_id, charge.payerId);
    assert.equal(sub.first_charge_id, charge.id);
    assert.equal(sub.first_paid_charge_id, charge.id);
    const purchases = await rows('SELECT subscription_id FROM purchases WHERE charge_id = ?', [charge.id]);
    assert.deepEqual(purchases.map((p) => p.subscription_id), [sub.id]);
    assert.equal(started.length - before, 1);

    // The notice repeated: the reference is known now, nothing changes and nothing is announced again.
    assert.equal(await subscriptionService.adoptFromWebhook({ id: ref, metadata: { chargeId: String(charge.id) } }, PROVIDER), null);
    assert.equal((await subOf(ref)).length, 1);
    assert.equal(started.length - before, 1);
  });

  it('one charge never starts two subscriptions: the direct path and the webhook running together record one subscription and announce one start', async () => {
    const charge = await pendingCharge();
    const ref = newRef();
    const before = started.length;
    const direct = async () => {
      // As OneClickChargeService does after Stripe answers: settle, then start.
      const settlement = (subscriptionService as unknown as { settlement: ChargeSettlementService }).settlement;
      const settled = await settlement.settle(charge.id, 'paid', ref, { oneClick: true });
      return subscriptionService.start(settled, ref);
    };
    const results = await Promise.allSettled([
      direct(),
      subscriptionService.adoptFromWebhook({ id: ref, metadata: { chargeId: String(charge.id) } }, PROVIDER),
    ]);
    for (const r of results) assert.notEqual(r.status, 'rejected', r.status === 'rejected' ? String(r.reason) : '');
    assert.equal((await subOf(ref)).length, 1);
    assert.equal((await rows('SELECT id FROM purchases WHERE charge_id = ?', [charge.id])).length, 1);
    assert.equal(started.length - before, 1);
  });

  it('is left alone for a Checkout charge, a failed one and another provider\'s', async () => {
    for (const [label, charge] of [
      ['checkout', await pendingCharge({ kind: 'checkout' })],
      ['failed', await pendingCharge({ status: 'failed' })],
      ['other provider', await pendingCharge({ providerId: OTHER_PROVIDER })],
    ] as const) {
      const ref = newRef();
      assert.equal(await subscriptionService.adoptFromWebhook({ id: ref, metadata: { chargeId: String(charge.id) } }, PROVIDER), null, label);
      assert.equal((await subOf(ref)).length, 0, label);
    }
  });

  it('a subscription that could not be recorded the first time is recorded when the notice is sent again', async () => {
    const charge = await pendingCharge();
    const ref = newRef();
    remote.failNext = 1; // Stripe is briefly unreachable when the notice first arrives
    await assert.rejects(subscriptionService.adoptFromWebhook({ id: ref, metadata: { chargeId: String(charge.id) } }, PROVIDER), /unreachable/);
    assert.equal((await subOf(ref)).length, 0);
    // Stripe sends the notice again: this is what makes "a subscription is never left unrecorded" true.
    await subscriptionService.adoptFromWebhook({ id: ref, metadata: { chargeId: String(charge.id) } }, PROVIDER);
    assert.equal((await subOf(ref)).length, 1, 'the retried notice records the subscription');
    assert.equal((await rows('SELECT status FROM charges WHERE id = ?', [charge.id]))[0].status, 'paid');
  });

  it('a charge already paid whose subscription was never recorded is started when the notice arrives, once, and a replay changes nothing', async () => {
    // As after a direct one-click: the charge is settled as paid (purchases made), then `start` failed.
    const charge = await pendingCharge();
    const settlement = (subscriptionService as unknown as { settlement: ChargeSettlementService }).settlement;
    await settlement.settle(charge.id, 'paid', 'sub_lost', { oneClick: true });
    const ref = newRef();
    const before = started.length;
    const adopted = await subscriptionService.adoptFromWebhook({ id: ref, metadata: { chargeId: String(charge.id) } }, PROVIDER);
    assert.ok(adopted);
    const sub = (await subOf(ref))[0];
    assert.equal(sub.first_charge_id, charge.id);
    assert.deepEqual((await rows('SELECT subscription_id FROM purchases WHERE charge_id = ?', [charge.id])).map((p) => p.subscription_id), [sub.id]);
    assert.equal(started.length - before, 1);
    assert.equal((await rows('SELECT status FROM charges WHERE id = ?', [charge.id]))[0].status, 'paid');
    assert.equal(await subscriptionService.adoptFromWebhook({ id: ref, metadata: { chargeId: String(charge.id) } }, PROVIDER), null);
    assert.equal((await subOf(ref)).length, 1);
    assert.equal(started.length - before, 1);
  });

  it('a paid charge whose start failed is recovered by the retried notice (Stripe unreachable the first time)', async () => {
    const charge = await pendingCharge({ status: 'paid' });
    const ref = newRef();
    remote.failNext = 1;
    await assert.rejects(subscriptionService.adoptFromWebhook({ id: ref, metadata: { chargeId: String(charge.id) } }, PROVIDER), /unreachable/);
    assert.equal((await subOf(ref)).length, 0);
    await subscriptionService.adoptFromWebhook({ id: ref, metadata: { chargeId: String(charge.id) } }, PROVIDER);
    assert.equal((await subOf(ref)).length, 1);
  });

  it('a paid off-session charge of another provider or of the Checkout kind is still left alone', async () => {
    for (const charge of [await pendingCharge({ status: 'paid', providerId: OTHER_PROVIDER }), await pendingCharge({ status: 'paid', kind: 'checkout' })]) {
      const ref = newRef();
      assert.equal(await subscriptionService.adoptFromWebhook({ id: ref, metadata: { chargeId: String(charge.id) } }, PROVIDER), null);
      assert.equal((await subOf(ref)).length, 0);
    }
  });

  it('a notice with a second, different reference for a charge that already has a subscription starts no second subscription', async () => {
    const charge = await pendingCharge();
    const first = newRef();
    await subscriptionService.adoptFromWebhook({ id: first, metadata: { chargeId: String(charge.id) } }, PROVIDER);
    const second = newRef();
    const before = started.length;
    await subscriptionService.adoptFromWebhook({ id: second, metadata: { chargeId: String(charge.id) } }, PROVIDER).catch(() => null);
    assert.equal((await rows('SELECT id FROM subscriptions WHERE first_charge_id = ?', [charge.id])).length, 1, 'one charge, one subscription');
    assert.equal(started.length - before, 0);
  });
});
