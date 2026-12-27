/**
 * Real-SQL checks for refunds: `RefundService.refundItems` over the real stores with a fake Stripe
 * gateway (a refund Stripe accepts cannot be made from an end-to-end spec), and the store queries it and the
 * Charges list rely on (`ChargeStore.findFiltered`, `ChargeRefundStore.sumRecordedCents`, `PurchaseStore.revoke`,
 * `ChargeItemStore.markRefunded`). Not a unit test (`.integration.ts`).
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
import { ChargeService } from '../../application/services/ChargeService';
import { ChargeEventService } from '../../application/services/ChargeEventService';
import { PurchaseService } from '../../application/services/PurchaseService';
import { RefundService } from '../../application/services/RefundService';
import { CHARGE_REFUNDED, type ChargeRefunded } from '../../public';
import { charges } from '../../infrastructure/schemas/charges.generated';
import { testCredentials } from '../fixtures/credentials';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (url.includes(':3306')) throw new Error('Refusing to run against port 3306');

const OWNER = 880041;
const OTHER_OWNER = 880042;
const PROVIDER = 880051;
const PRODUCT_A = 880061;
const PRODUCT_B = 880062;
const PRODUCT_C = 880063;
const PRICE = 880071;

let pool: Pool;
let db: AppDb;
let chargeStore: ChargeStore;
let itemStore: ChargeItemStore;
let refundStore: ChargeRefundStore;
let purchaseStore: PurchaseStore;
let bus: EventBus;
let service: RefundService;
let published: ChargeRefunded[];
let gatewayCalls: { config: unknown; request: { paymentIntentReference: string; amountCents: number; idempotencyKey: string } }[];
let gatewayFails: string | null;
let lookup: string | null;
let payerSeq = 880200;

before(() => {
  pool = createPool(url);
  db = drizzle(pool);
  chargeStore = new ChargeStore(db);
  itemStore = new ChargeItemStore(db);
  refundStore = new ChargeRefundStore(db);
  purchaseStore = new PurchaseStore(db);
  bus = new EventBus();
  published = [];
  bus.on<ChargeRefunded>(CHARGE_REFUNDED, (event) => { published.push(event); });
  const chargeService = new ChargeService(chargeStore, itemStore);
  const events = new ChargeEventService(new ChargeEventStore(db));
  const providers = { findById: async () => ({ config: { toJSON: () => ({ secretKey: 'sk_test_fake' }) } }) };
  service = new RefundService(chargeService, events, providers as never, new PurchaseService(purchaseStore, itemStore), itemStore, refundStore, bus, testCredentials());
  gatewayCalls = [];
  gatewayFails = null;
  lookup = null;
  (service as unknown as { stripe: unknown }).stripe = {
    refund: async (config: unknown, request: (typeof gatewayCalls)[number]['request']) => {
      gatewayCalls.push({ config, request });
      if (gatewayFails) throw new Error(gatewayFails);
      return { reference: `re_${gatewayCalls.length}` };
    },
    paymentIntentOfCheckout: async () => lookup,
  };
});

after(async () => {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT id FROM charges WHERE owner_id IN (?, ?)', [OWNER, OTHER_OWNER]);
  const ids = rows.map((r) => r.id as number);
  if (ids.length > 0) {
    await pool.query('DELETE FROM charge_refunds WHERE charge_id IN (?)', [ids]);
    await pool.query('DELETE FROM charge_events WHERE charge_id IN (?)', [ids]);
    await pool.query('DELETE FROM charge_items WHERE charge_id IN (?)', [ids]);
    await pool.query('DELETE FROM purchases WHERE charge_id IN (?)', [ids]);
    await db.delete(charges).where(inArray(charges.id, ids));
  }
  await pool.end();
});

interface SeedOptions {
  items: { productId: number; amount: string }[];
  status?: string;
  ownerId?: number;
  payerId?: number;
  paymentReference?: string | null;
  providerReference?: string | null;
  refundState?: string;
  createdAt?: string;
  purchases?: boolean;
}

async function seed(o: SeedOptions) {
  const amount = (o.items.reduce((s, i) => s + Math.round(parseFloat(i.amount) * 100), 0) / 100).toFixed(2);
  const payerId = o.payerId ?? ++payerSeq;
  const [res] = await pool.query<ResultSetHeader>(
    `INSERT INTO charges (context_type, context_id, metadata, payer_id, price_id, provider_id, amount, currency_code, status, kind,
                          provider_reference, payment_reference, refund_state, owner_id, created_at)
     VALUES ('e2e_other', 1, '{}', ?, ?, ?, ?, 'USD', ?, 'checkout', ?, ?, ?, ?, IFNULL(?, CURRENT_TIMESTAMP))`,
    [payerId, PRICE, PROVIDER, amount, o.status ?? 'paid', o.providerReference ?? null, o.paymentReference === undefined ? 'pi_int' : o.paymentReference,
      o.refundState ?? 'none', o.ownerId ?? OWNER, o.createdAt ?? null],
  );
  const itemIds: number[] = [];
  for (const [i, item] of o.items.entries()) {
    const [r] = await pool.query<ResultSetHeader>(
      'INSERT INTO charge_items (charge_id, price_id, product_id, amount, position) VALUES (?, ?, ?, ?, ?)',
      [res.insertId, PRICE, item.productId, item.amount, i],
    );
    itemIds.push(r.insertId);
    if (o.purchases !== false) {
      await pool.query(
        'INSERT INTO purchases (payer_id, product_id, charge_id, price_id, purchase_key, owner_id) VALUES (?, ?, ?, ?, ?, ?)',
        [payerId, item.productId, res.insertId, PRICE, `${res.insertId}:${item.productId}`, o.ownerId ?? OWNER],
      );
    }
  }
  return { id: res.insertId, itemIds, payerId, amount };
}

const rows = async (sql: string, args: unknown[] = []) => (await pool.query<RowDataPacket[]>(sql, args))[0];

describe('RefundService.refundItems over real SQL (fake Stripe)', () => {
  it('refunds one item: one Stripe call with the key, the item and its purchase only, a partial state, the event and the log', async () => {
    const c = await seed({ items: [{ productId: PRODUCT_A, amount: '6.00' }, { productId: PRODUCT_B, amount: '4.00' }] });
    gatewayCalls.length = 0;
    published.length = 0;
    const saved = await service.refundItems(c.id, [c.itemIds[0]], OWNER);

    assert.equal(gatewayCalls.length, 1);
    assert.deepEqual(gatewayCalls[0].request, { paymentIntentReference: 'pi_int', amountCents: 600, idempotencyKey: `refund-${c.id}-${c.itemIds[0]}` });
    assert.equal(saved.refundState, 'partial');
    const refunds = await rows('SELECT * FROM charge_refunds WHERE charge_id = ?', [c.id]);
    assert.equal(refunds.length, 1);
    assert.equal(refunds[0].status, 'succeeded');
    assert.equal(refunds[0].amount, '6.00');
    assert.equal(refunds[0].source, 'panel');
    assert.equal(refunds[0].charge_item_id, c.itemIds[0]);
    assert.match(refunds[0].provider_reference, /^re_/);
    const items = await rows('SELECT id, refunded_at FROM charge_items WHERE charge_id = ? ORDER BY id', [c.id]);
    assert.notEqual(items[0].refunded_at, null);
    assert.equal(items[1].refunded_at, null);
    const purchases = await rows('SELECT product_id, deleted_at FROM purchases WHERE charge_id = ? ORDER BY id', [c.id]);
    assert.notEqual(purchases[0].deleted_at, null);
    assert.equal(purchases[1].deleted_at, null);
    assert.deepEqual(await purchaseStore.findProductIdsByPayer(c.payerId, OWNER), [PRODUCT_B]);
    const log = await rows("SELECT payload FROM charge_events WHERE charge_id = ? AND type = 'refunded'", [c.id]);
    assert.equal(log.length, 1);
    assert.deepEqual(JSON.parse(log[0].payload), { amount: '6.00', itemIds: [c.itemIds[0]], source: 'panel' });
    assert.equal(published.length, 1);
    assert.equal(published[0].payload.full, false);
    assert.equal(published[0].payload.refundAmount, '6.00');
    assert.equal(published[0].payload.refundedTotal, '6.00');
    assert.equal(published[0].payload.source, 'panel');
    assert.deepEqual(published[0].payload.refundedItems.map((i) => i.productId), [PRODUCT_A]);
    assert.equal(await refundStore.sumRecordedCents(c.id), 600);

    // The rest: one more call, the state turns full, and nothing is left.
    const full = await service.refundItems(c.id, 'all', OWNER);
    assert.equal(full.refundState, 'full');
    assert.equal(gatewayCalls.length, 2);
    assert.equal(gatewayCalls[1].request.amountCents, 400);
    assert.equal(published[1].payload.full, true);
    assert.equal(published[1].payload.refundedTotal, '10.00');
    assert.equal(await refundStore.sumRecordedCents(c.id), 1000);
    assert.deepEqual(await purchaseStore.findProductIdsByPayer(c.payerId, OWNER), []);
    await assert.rejects(service.refundItems(c.id, 'all', OWNER), /Nothing left to refund/);
  });

  it('several items make one Stripe refund with the sum and a sorted idempotency key, and one row per item', async () => {
    const c = await seed({ items: [{ productId: PRODUCT_A, amount: '6.00' }, { productId: PRODUCT_B, amount: '4.00' }] });
    gatewayCalls.length = 0;
    published.length = 0;
    const saved = await service.refundItems(c.id, [c.itemIds[1], c.itemIds[0]], OWNER);
    assert.equal(gatewayCalls.length, 1);
    assert.equal(gatewayCalls[0].request.amountCents, 1000);
    assert.equal(gatewayCalls[0].request.idempotencyKey, `refund-${c.id}-${c.itemIds[0]}-${c.itemIds[1]}`);
    assert.equal(saved.refundState, 'full');
    const refunds = await rows('SELECT amount, status, provider_reference FROM charge_refunds WHERE charge_id = ? ORDER BY id', [c.id]);
    assert.deepEqual(refunds.map((r) => [r.amount, r.status]), [['4.00', 'succeeded'], ['6.00', 'succeeded']]);
    assert.equal(new Set(refunds.map((r) => r.provider_reference)).size, 1);
    assert.equal(published.length, 1);
  });

  it('a double submit of the same item on a multi-item charge refunds it once', async () => {
    const c = await seed({ items: [{ productId: PRODUCT_A, amount: '6.00' }, { productId: PRODUCT_B, amount: '4.00' }, { productId: PRODUCT_C, amount: '10.00' }] });
    published.length = 0;
    const results = await Promise.allSettled([
      service.refundItems(c.id, [c.itemIds[0]], OWNER),
      service.refundItems(c.id, [c.itemIds[0]], OWNER),
    ]);

    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    assert.match(String(failed.reason.message), /already refunded/);
    const refunds = await rows('SELECT status FROM charge_refunds WHERE charge_id = ?', [c.id]);
    assert.deepEqual(refunds.map((r) => r.status), ['succeeded']);
    assert.equal(published.length, 1);
    const log = await rows("SELECT id FROM charge_events WHERE charge_id = ? AND type = 'refunded'", [c.id]);
    assert.equal(log.length, 1);
  });

  it('a refund that makes the charge whole also finishes its zero-amount items (stamped, purchase revoked), and lists only the paid items in the event', async () => {
    const c = await seed({ items: [{ productId: PRODUCT_A, amount: '10.00' }, { productId: PRODUCT_B, amount: '0.00' }] });
    published.length = 0;
    const saved = await service.refundItems(c.id, 'all', OWNER);
    assert.equal(saved.refundState, 'full');
    const items = await rows('SELECT id, refunded_at FROM charge_items WHERE charge_id = ? ORDER BY id', [c.id]);
    assert.ok(items.every((i) => i.refunded_at !== null), 'both items stamped');
    assert.equal((await rows('SELECT id FROM purchases WHERE charge_id = ? AND deleted_at IS NULL', [c.id])).length, 0);
    assert.deepEqual(await purchaseStore.findProductIdsByPayer(c.payerId, OWNER), []);
    assert.equal(published.length, 1);
    assert.equal(published[0].payload.full, true);
    assert.deepEqual(published[0].payload.refundedItems.map((i) => i.productId), [PRODUCT_A]);
    assert.equal((await rows('SELECT id FROM charge_refunds WHERE charge_id = ?', [c.id])).length, 1);
  });

  it('picking only the paid item of a charge with a zero-amount item makes it whole too; with a second paid item left it does not', async () => {
    const whole = await seed({ items: [{ productId: PRODUCT_A, amount: '10.00' }, { productId: PRODUCT_B, amount: '0.00' }] });
    await service.refundItems(whole.id, [whole.itemIds[0]], OWNER);
    assert.equal((await rows('SELECT refund_state FROM charges WHERE id = ?', [whole.id]))[0].refund_state, 'full');
    assert.equal((await rows('SELECT id FROM charge_items WHERE charge_id = ? AND refunded_at IS NULL', [whole.id])).length, 0);
    assert.equal((await rows('SELECT id FROM purchases WHERE charge_id = ? AND deleted_at IS NULL', [whole.id])).length, 0);

    const part = await seed({ items: [{ productId: PRODUCT_A, amount: '6.00' }, { productId: PRODUCT_B, amount: '4.00' }, { productId: PRODUCT_C, amount: '0.00' }] });
    await service.refundItems(part.id, [part.itemIds[0]], OWNER);
    assert.equal((await rows('SELECT refund_state FROM charges WHERE id = ?', [part.id]))[0].refund_state, 'partial');
    const items = await rows('SELECT id, refunded_at FROM charge_items WHERE charge_id = ? ORDER BY id', [part.id]);
    assert.deepEqual(items.map((i) => i.refunded_at !== null), [true, false, false]);
    assert.equal((await rows('SELECT id FROM purchases WHERE charge_id = ? AND deleted_at IS NULL', [part.id])).length, 2);
  });

  it('the same item submitted five times at once refunds it once; different items at once all succeed and the charge ends full', async () => {
    const c = await seed({ items: [{ productId: PRODUCT_A, amount: '6.00' }, { productId: PRODUCT_B, amount: '4.00' }] });
    gatewayCalls.length = 0;
    published.length = 0;
    const same = await Promise.allSettled(Array.from({ length: 5 }, () => service.refundItems(c.id, [c.itemIds[0]], OWNER)));
    assert.equal(same.filter((r) => r.status === 'fulfilled').length, 1);
    assert.ok(same.filter((r): r is PromiseRejectedResult => r.status === 'rejected').every((r) => /already refunded/.test(String(r.reason.message))));
    assert.equal(gatewayCalls.length, 1);
    assert.equal((await rows('SELECT id FROM charge_refunds WHERE charge_id = ? AND status = ?', [c.id, 'succeeded'])).length, 1);

    // The other item and "all" at the same time: no more than what is left is ever refunded.
    const rest = await Promise.allSettled([service.refundItems(c.id, [c.itemIds[1]], OWNER), service.refundItems(c.id, 'all', OWNER)]);
    assert.equal(rest.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(await refundStore.sumRecordedCents(c.id), 1000);
    assert.equal((await rows('SELECT refund_state FROM charges WHERE id = ?', [c.id]))[0].refund_state, 'full');
    assert.equal((await rows("SELECT id FROM charge_events WHERE charge_id = ? AND type = 'refunded'", [c.id])).length, 2);
    assert.equal(published.length, 2);
  });

  it('a Stripe dashboard report racing a panel refund counts it once, and concurrent reports of growing totals end at the largest', async () => {
    const c = await seed({ items: [{ productId: PRODUCT_A, amount: '6.00' }, { productId: PRODUCT_B, amount: '4.00' }], paymentReference: 'pi_race' });
    published.length = 0;
    const report = (cents: number) => service.recordFromStripe('pi_race', cents, {});
    await Promise.all([service.refundItems(c.id, [c.itemIds[0]], OWNER), report(600), report(600)]);
    assert.equal(await refundStore.sumRecordedCents(c.id), 600);
    await Promise.all([report(700), report(1000), report(800), report(1000), report(600)]);
    assert.equal(await refundStore.sumRecordedCents(c.id), 1000);
    assert.equal((await rows('SELECT refund_state FROM charges WHERE id = ?', [c.id]))[0].refund_state, 'full');
    assert.equal((await rows('SELECT id FROM purchases WHERE charge_id = ? AND deleted_at IS NULL', [c.id])).length, 0);
    const refunds = await rows('SELECT id FROM charge_refunds WHERE charge_id = ?', [c.id]);
    assert.equal((await rows("SELECT id FROM charge_events WHERE charge_id = ? AND type = 'refunded'", [c.id])).length, published.length);
    assert.ok(published.length <= refunds.length);
  });

  it('a Stripe failure marks the rows failed, changes nothing else, frees the amount and throws a 502', async () => {
    const c = await seed({ items: [{ productId: PRODUCT_A, amount: '6.00' }, { productId: PRODUCT_B, amount: '4.00' }] });
    gatewayFails = 'card_declined_or_whatever';
    published.length = 0;
    await assert.rejects(service.refundItems(c.id, 'all', OWNER), (e: Error & { getStatus?: () => number }) => {
      assert.equal(e.getStatus?.(), 502);
      assert.equal(e.message, 'Stripe refused the refund: card_declined_or_whatever');
      return true;
    });
    gatewayFails = null;
    assert.deepEqual((await rows('SELECT status FROM charge_refunds WHERE charge_id = ?', [c.id])).map((r) => r.status), ['failed', 'failed']);
    assert.equal((await rows('SELECT refunded_at FROM charge_items WHERE charge_id = ? AND refunded_at IS NOT NULL', [c.id])).length, 0);
    assert.equal((await rows('SELECT id FROM purchases WHERE charge_id = ? AND deleted_at IS NOT NULL', [c.id])).length, 0);
    assert.equal((await rows('SELECT refund_state FROM charges WHERE id = ?', [c.id]))[0].refund_state, 'none');
    assert.equal((await rows("SELECT id FROM charge_events WHERE charge_id = ? AND type = 'refunded'", [c.id])).length, 0);
    assert.equal(published.length, 0);
    assert.equal(await refundStore.sumRecordedCents(c.id), 0);
    // The retry works, and the failed rows stay as history.
    await service.refundItems(c.id, 'all', OWNER);
    assert.deepEqual((await rows('SELECT status FROM charge_refunds WHERE charge_id = ? ORDER BY id', [c.id])).map((r) => r.status), ['failed', 'failed', 'succeeded', 'succeeded']);
    assert.equal(await refundStore.sumRecordedCents(c.id), 1000);
  });

  it('a checkout charge without a stored PaymentIntent gets it from the session once, and keeps it', async () => {
    const c = await seed({ items: [{ productId: PRODUCT_A, amount: '5.00' }, { productId: PRODUCT_B, amount: '5.00' }], paymentReference: null, providerReference: 'cs_test_int' });
    lookup = 'pi_from_session';
    gatewayCalls.length = 0;
    await service.refundItems(c.id, [c.itemIds[0]], OWNER);
    assert.equal(gatewayCalls[0].request.paymentIntentReference, 'pi_from_session');
    assert.equal((await rows('SELECT payment_reference FROM charges WHERE id = ?', [c.id]))[0].payment_reference, 'pi_from_session');
    lookup = null;
    await service.refundItems(c.id, 'all', OWNER);
    assert.equal(gatewayCalls[1].request.paymentIntentReference, 'pi_from_session');

    const none = await seed({ items: [{ productId: PRODUCT_A, amount: '5.00' }], paymentReference: null, providerReference: 'cs_test_gone' });
    await assert.rejects(service.refundItems(none.id, 'all', OWNER), /This charge has no payment to refund/);
    assert.equal((await rows('SELECT id FROM charge_refunds WHERE charge_id = ?', [none.id])).length, 0);
  });

  it('what a dashboard refund already recorded (pending or succeeded) limits a panel refund; a failed row does not', async () => {
    const c = await seed({ items: [{ productId: PRODUCT_A, amount: '10.00' }] });
    await pool.query("INSERT INTO charge_refunds (charge_id, charge_item_id, amount, source, status, owner_id) VALUES (?, NULL, '3.00', 'stripe', 'succeeded', ?)", [c.id, OWNER]);
    await pool.query("INSERT INTO charge_refunds (charge_id, charge_item_id, amount, source, status, owner_id) VALUES (?, NULL, '9.00', 'panel', 'failed', ?)", [c.id, OWNER]);
    assert.equal(await refundStore.sumRecordedCents(c.id), 300);
    await assert.rejects(service.refundItems(c.id, 'all', OWNER), /The refund exceeds what is left on this charge/);
    await pool.query("INSERT INTO charge_refunds (charge_id, charge_item_id, amount, source, status, owner_id) VALUES (?, NULL, '1.00', 'stripe', 'pending', ?)", [c.id, OWNER]);
    assert.equal(await refundStore.sumRecordedCents(c.id), 400);
  });

  it('another owner cannot refund the charge', async () => {
    const c = await seed({ items: [{ productId: PRODUCT_A, amount: '10.00' }] });
    await assert.rejects(service.refundItems(c.id, 'all', OTHER_OWNER), /not found/);
    assert.equal((await rows('SELECT id FROM charge_refunds WHERE charge_id = ?', [c.id])).length, 0);
  });
});

describe('stores (real SQL)', () => {
  it('PurchaseStore.revoke soft-deletes only the given products of that charge, once', async () => {
    const payerId = ++payerSeq;
    const first = await seed({ items: [{ productId: PRODUCT_A, amount: '1.00' }, { productId: PRODUCT_B, amount: '1.00' }], payerId });
    const second = await seed({ items: [{ productId: PRODUCT_A, amount: '1.00' }], payerId });
    await purchaseStore.revoke(first.id, []);
    assert.deepEqual((await rows('SELECT id FROM purchases WHERE charge_id = ? AND deleted_at IS NOT NULL', [first.id])).length, 0);
    await purchaseStore.revoke(first.id, [PRODUCT_A]);
    const [a, b] = await rows('SELECT product_id, deleted_at FROM purchases WHERE charge_id = ? ORDER BY id', [first.id]);
    assert.notEqual(a.deleted_at, null);
    assert.equal(b.deleted_at, null);
    // The other charge's purchase of the same product still counts.
    assert.deepEqual((await purchaseStore.findProductIdsByPayer(payerId, OWNER)).sort(), [PRODUCT_A, PRODUCT_B].sort());
    const stamp = (await rows('SELECT deleted_at FROM purchases WHERE id = (SELECT MIN(id) FROM purchases WHERE charge_id = ?)', [first.id]))[0].deleted_at;
    await new Promise((r) => setTimeout(r, 1100));
    await purchaseStore.revoke(first.id, [PRODUCT_A]);
    assert.deepEqual((await rows('SELECT deleted_at FROM purchases WHERE id = (SELECT MIN(id) FROM purchases WHERE charge_id = ?)', [first.id]))[0].deleted_at, stamp);
    await purchaseStore.revoke(second.id, [PRODUCT_A]);
    assert.deepEqual(await purchaseStore.findProductIdsByPayer(payerId, OWNER), [PRODUCT_B]);
    // The revoked row keeps its key: buying again is a different charge and a different key.
    assert.equal((await rows('SELECT id FROM purchases WHERE purchase_key = ?', [`${first.id}:${PRODUCT_A}`])).length, 1);
  });

  it('ChargeItemStore.markRefunded stamps only the unrefunded items of the charge', async () => {
    const c = await seed({ items: [{ productId: PRODUCT_A, amount: '1.00' }, { productId: PRODUCT_B, amount: '1.00' }], purchases: false });
    const early = new Date('2024-02-03T10:00:00Z');
    await itemStore.markRefunded(c.id, [c.itemIds[0]], early);
    await itemStore.markRefunded(c.id, c.itemIds, new Date('2025-05-05T10:00:00Z'));
    const items = await itemStore.findByChargeId(c.id);
    assert.equal(items[0].refundedAt?.toISOString(), early.toISOString());
    assert.equal(items[1].refundedAt?.toISOString(), '2025-05-05T10:00:00.000Z');
    // Items of another charge are not touched.
    const other = await seed({ items: [{ productId: PRODUCT_A, amount: '1.00' }], purchases: false });
    await itemStore.markRefunded(c.id, other.itemIds);
    assert.equal((await itemStore.findByChargeId(other.id))[0].refundedAt, null);
  });

  it('ChargeStore.findFiltered: newest first, status, refunded, payers, dates, owner scope, paging and the empty id list', async () => {
    const owner = OWNER + 1000;
    const p1 = ++payerSeq;
    const p2 = ++payerSeq;
    const mk = (day: string, status: string, refundState: string, payerId: number, ownerId = owner) =>
      seed({ items: [{ productId: PRODUCT_A, amount: '1.00' }], status, refundState, payerId, ownerId, createdAt: `${day} 12:00:00`, purchases: false });
    const a = await mk('2025-04-01', 'paid', 'none', p1);
    const b = await mk('2025-04-02', 'paid', 'partial', p2);
    const c = await mk('2025-04-03', 'failed', 'none', p1);
    const d = await mk('2025-04-04', 'paid', 'full', p1);
    const foreign = await mk('2025-04-05', 'paid', 'none', p1, OTHER_OWNER);
    try {
      const all = await chargeStore.findFiltered({}, 0, 20, owner);
      assert.deepEqual(all.rows.map((r) => r.id), [d.id, c.id, b.id, a.id]);
      assert.equal(all.total, 4);
      assert.deepEqual((await chargeStore.findFiltered({ status: 'paid' }, 0, 20, owner)).rows.map((r) => r.id), [d.id, b.id, a.id]);
      assert.deepEqual((await chargeStore.findFiltered({ refunded: true }, 0, 20, owner)).rows.map((r) => r.id), [d.id, b.id]);
      assert.deepEqual((await chargeStore.findFiltered({ payerIds: [p1] }, 0, 20, owner)).rows.map((r) => r.id), [d.id, c.id, a.id]);
      assert.deepEqual((await chargeStore.findFiltered({ payerIds: [] }, 0, 20, owner)), { rows: [], total: 0 });
      assert.deepEqual((await chargeStore.findFiltered({ from: new Date('2025-04-02T00:00:00Z'), to: new Date('2025-04-03T23:59:59.999Z') }, 0, 20, owner)).rows.map((r) => r.id), [c.id, b.id]);
      const page = await chargeStore.findFiltered({}, 1, 2, owner);
      assert.deepEqual(page.rows.map((r) => r.id), [c.id, b.id]);
      assert.equal(page.total, 4);
      // Owner scope: another owner's charge is never in the list; no scope (the admin) sees it.
      assert.equal((await chargeStore.findFiltered({}, 0, 50, owner)).rows.some((r) => r.id === foreign.id), false);
      assert.equal((await chargeStore.findFiltered({ payerIds: [p1] }, 0, 50)).rows.some((r) => r.id === foreign.id), true);
    } finally {
      await pool.query('DELETE FROM charge_items WHERE charge_id IN (?)', [[a.id, b.id, c.id, d.id, foreign.id]]);
      await pool.query('DELETE FROM charges WHERE owner_id = ?', [owner]);
    }
  });

  it('ChargeStore.findByPaymentReference finds the charge by its PaymentIntent, and by nothing else', async () => {
    const ref = `pi_find_${Date.now()}`;
    const c = await seed({ items: [{ productId: PRODUCT_A, amount: '1.00' }], paymentReference: ref, providerReference: 'cs_other', purchases: false });
    assert.equal((await chargeStore.findByPaymentReference(ref))?.id, c.id);
    assert.equal(await chargeStore.findByPaymentReference('cs_other'), null);
    assert.equal(await chargeStore.findByPaymentReference('pi_nope'), null);
  });
});
