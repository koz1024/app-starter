import { test, expect, request, type APIRequestContext } from '@playwright/test';
import mysql from 'mysql2/promise';
import Stripe from 'stripe';
import { BASE_URL, HX, mainOf, unique, userApi, type JsonClient } from '../../../../shared/tests/support/e2e';

/**
 * Feature 002 (docs/app/features/002-payment.md): a seller's products, prices and Stripe keys, and
 * what a logged-in payer buys from them. Test names start with the criterion number (`C1` ...).
 *
 * Stripe is never called. The provider's secret key is a fake, so anything that would reach Stripe
 * (starting a real Checkout, a panel refund, cancelling at Stripe) is covered by the unit tests, not
 * here. Instead, as `CheckoutService` and `SubscriptionService.start` would leave them, charges and
 * subscriptions are inserted straight into the verification database (`DATABASE_URL`), and
 * everything after that is driven by signed webhooks to `/api/webhooks/stripe`, which the app
 * verifies with the provider's sealed webhook secret.
 */

const DATABASE_URL = process.env.DATABASE_URL ?? 'mysql://root:verify@127.0.0.1:3307/app_starter';
const SECRET_KEY = `sk_test_${unique('e2e').replace(/-/g, '')}4321`;
const WEBHOOK_SECRET = `whsec_${unique('e2e002').replace(/-/g, '')}`;
const compact = (prefix: string) => unique(prefix).replace(/-/g, '');
const subOf = (client: JsonClient) => JSON.parse(Buffer.from(client.token!.split('.')[1], 'base64url').toString()).sub as number;

interface Prod { id: number; name: string; priceId: number }

test.describe('002 payments', { tag: '@002' }, () => {
  // The tests build on each other's purchases (C7 reads what C2–C6 created), so they run in order, in one worker.
  test.describe.configure({ mode: 'serial' });

  let db: mysql.Connection;
  let anon: APIRequestContext;
  let seller: JsonClient;
  let otherSeller: JsonClient;
  let buyer: JsonClient;
  let otherBuyer: JsonClient;
  let sellerId: number;
  let buyerId: number;
  let otherBuyerId: number;
  let providerId: number;
  const stripe = new Stripe('sk_test_unused');
  const P = {} as Record<'one' | 'refund' | 'sub' | 'owned', Prod>;

  const q = async (sql: string, args: unknown[] = []) => ((await db.query(sql, args)) as [any[], unknown])[0];

  async function makeProduct(label: string, price: Record<string, unknown> = {}): Promise<Prod> {
    const product = await seller.post('/api/products', { key: compact('p').replace(/^[^a-z]*/, 'p'), name: `${label} ${unique('n')}` });
    const made = await seller.post('/api/prices', { productId: product.id, providerId, currentPrice: '9.00', regularPrice: '9.00', currencyCode: 'USD', currencySymbol: '$', ...price });
    return { id: product.id, name: product.name, priceId: made.id };
  }

  /** A pending charge of one item, as `CheckoutService.start` records it before Stripe answers. */
  async function pendingCharge(payerId: number, product: Prod): Promise<number> {
    const [res] = (await db.query(
      `INSERT INTO charges (context_type, context_id, metadata, payer_id, price_id, provider_id, amount, currency_code, status, owner_id)
       VALUES ('direct', ?, ?, ?, ?, ?, '9.00', 'USD', 'pending', ?)`,
      [payerId, JSON.stringify({ priceId: product.priceId }), payerId, product.priceId, providerId, sellerId],
    )) as [{ insertId: number }, unknown];
    await db.query(`INSERT INTO charge_items (charge_id, price_id, product_id, amount, position) VALUES (?, ?, ?, '9.00', 0)`, [res.insertId, product.priceId, product.id]);
    return res.insertId;
  }

  /** Posts a signed Stripe event; `signature` overrides the header. */
  async function stripeEvent(type: string, object: Record<string, unknown>, signature?: string) {
    const payload = JSON.stringify({ id: unique('evt'), object: 'event', api_version: '2024-06-20', created: Math.floor(Date.now() / 1000), type, data: { object } });
    const header = signature ?? stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
    const res = await anon.post('/api/webhooks/stripe', { data: payload, headers: { 'content-type': 'application/json', 'stripe-signature': header } });
    return { status: res.status(), body: await res.text() };
  }
  const checkoutCompleted = (chargeId: number) =>
    stripeEvent('checkout.session.completed', { id: `cs_e2e_${chargeId}`, object: 'checkout.session', metadata: { chargeId: String(chargeId) } });

  /** A one-off charge, paid by the signed webhook. */
  async function pay(payerId: number, product: Prod): Promise<number> {
    const chargeId = await pendingCharge(payerId, product);
    expect((await checkoutCompleted(chargeId)).status).toBe(201);
    return chargeId;
  }

  const chargeRow = async (id: number) => (await q('SELECT * FROM charges WHERE id = ?', [id]))[0];
  const purchasesOf = (payerId: number) => q('SELECT * FROM purchases WHERE payer_id = ? ORDER BY id', [payerId]);
  const myPurchases = async (client: JsonClient) => (await (await client.raw.get('/purchases', { headers: HX })).json()).data.purchases as any[];

  test.beforeAll(async () => {
    db = await mysql.createConnection(DATABASE_URL);
    anon = await request.newContext({ baseURL: BASE_URL });
    [seller, otherSeller, buyer, otherBuyer] = await Promise.all([userApi(), userApi(), userApi(), userApi()]);
    [sellerId, buyerId, otherBuyerId] = [subOf(seller), subOf(buyer), subOf(otherBuyer)];
    const provider = await seller.post('/api/providers', {
      name: unique('Stripe'), type: 'Stripe', config: '{}', secretKey: SECRET_KEY, webhookSecret: WEBHOOK_SECRET,
    });
    providerId = provider.id;
    P.one = await makeProduct('One-off');
    P.refund = await makeProduct('Refundable');
    P.owned = await makeProduct('Owned');
    P.sub = await makeProduct('Monthly', { billingInterval: 'month', billingIntervalCount: 1 });
  });

  test.afterAll(async () => {
    for (const c of [seller, otherSeller, buyer, otherBuyer]) await c?.dispose();
    await anon?.dispose();
    await db?.end();
  });

  // ---------------------------------------------------------------- C1 keys

  test('C1 the provider keys are sealed at rest and never returned', async () => {
    const row = (await q('SELECT config, secret, secret_hint FROM payment_providers WHERE id = ?', [providerId]))[0];
    expect(row.secret.startsWith('v1:')).toBe(true);
    for (const leak of [SECRET_KEY, WEBHOOK_SECRET]) {
      expect(row.secret).not.toContain(leak);
      expect(row.config).not.toContain(leak);
    }
    expect(row.secret_hint).toBe('••••4321');

    const api = await seller.get(`/api/providers/${providerId}`);
    expect(api.secretHint).toBe('••••4321');
    const pages = [
      JSON.stringify(api),
      await (await seller.raw.get(`/providers/${providerId}`)).text(),
      await (await seller.raw.get(`/providers/${providerId}/edit`)).text(),
      JSON.stringify(await (await seller.raw.get(`/providers/${providerId}`, { headers: HX })).json()),
      JSON.stringify(await seller.get('/api/providers')),
    ];
    for (const page of pages) {
      expect(page).not.toContain(SECRET_KEY);
      expect(page).not.toContain(WEBHOOK_SECRET);
      expect(page).not.toContain('"secret"');
    }
  });

  test('C1 keys inside config are refused; a new key replaces the hint, leaving it out keeps it', async () => {
    const bad = await seller.raw.post('/api/providers', { data: { name: 'X', type: 'Stripe', config: JSON.stringify({ secretKey: 'sk_x' }) } });
    expect(bad.status()).toBe(400);
    const p = await seller.post('/api/providers', { name: unique('Second'), type: 'Stripe', config: '{}', secretKey: 'sk_test_first_1111' });
    expect((await seller.put(`/api/providers/${p.id}`, { name: 'Renamed' })).secretHint).toBe('••••1111');
    expect((await seller.put(`/api/providers/${p.id}`, { secretKey: 'sk_test_second_2222' })).secretHint).toBe('••••2222');
    const stored = (await q('SELECT secret FROM payment_providers WHERE id = ?', [p.id]))[0].secret as string;
    expect(stored).not.toContain('2222');
  });

  // ---------------------------------------------------------------- C2 settlement

  test('C2 a signed checkout.session.completed pays the charge and records the purchase for the payer', async () => {
    const chargeId = await pay(buyerId, P.one);
    const charge = await chargeRow(chargeId);
    expect(charge.status).toBe('paid');
    expect(charge.paid_at).not.toBeNull();
    const purchases = (await purchasesOf(buyerId)).filter((p: any) => p.charge_id === chargeId);
    expect(purchases).toHaveLength(1);
    expect(purchases[0]).toMatchObject({ product_id: P.one.id, owner_id: sellerId, deleted_at: null });
  });

  test('C2 a replayed webhook records nothing twice; a bad signature is a 401 and changes nothing', async () => {
    const chargeId = await pay(buyerId, P.owned);
    expect((await checkoutCompleted(chargeId)).status).toBe(201);
    expect((await purchasesOf(buyerId)).filter((p: any) => p.charge_id === chargeId)).toHaveLength(1);

    const pending = await pendingCharge(otherBuyerId, P.one);
    const forged = await stripeEvent('checkout.session.completed', { id: 'cs_forged', object: 'checkout.session', metadata: { chargeId: String(pending) } }, 't=1,v1=deadbeef');
    expect(forged.status).toBe(401);
    expect((await chargeRow(pending)).status).toBe('pending');
  });

  // ---------------------------------------------------------------- C3 checkout API

  test('C3 starting a checkout needs a session and a valid, existing price; an owned product is a 409', async () => {
    expect((await anon.post('/api/payments/checkout', { data: { priceId: P.one.priceId } })).status()).toBe(401);
    expect((await buyer.raw.post('/api/payments/checkout', { data: { priceId: 'x' } })).status()).toBe(400);
    expect((await buyer.raw.post('/api/payments/checkout', { data: { priceId: 99999999 } })).status()).toBe(404);
    const owned = await buyer.raw.post('/api/payments/checkout', { data: { priceId: P.owned.priceId } });
    expect(owned.status()).toBe(409);
    expect((await owned.json()).message).toBe('You already own this product');
  });

  test('C3 one click: no saved card answers needs_checkout; an owned product is a 409', async () => {
    const res = await otherBuyer.post('/api/payments/one-click', { priceId: P.one.priceId });
    expect(res).toEqual({ status: 'needs_checkout', reason: 'no_saved_card' });
    expect((await buyer.raw.post('/api/payments/one-click', { data: { priceId: P.owned.priceId } })).status()).toBe(409);
    expect((await anon.post('/api/payments/one-click', { data: { priceId: P.one.priceId } })).status()).toBe(401);
  });

  // ---------------------------------------------------------------- C4 my purchases

  test('C4 my purchases lists the caller\'s own purchases on both render paths, and only theirs', async () => {
    const full = await buyer.raw.get('/purchases');
    expect(full.status()).toBe(200);
    const main = mainOf(await full.text());
    expect(main).toContain('<h1>My purchases</h1>');
    expect(main).toContain(P.one.name);
    expect(main).toContain(`/purchases/billing/${sellerId}`);
    const names = (await myPurchases(buyer)).map((p) => p.productName);
    expect(names).toEqual(expect.arrayContaining([P.one.name, P.owned.name]));
    expect((await myPurchases(otherBuyer)).map((p) => p.productName)).not.toContain(P.one.name);
    expect((await myPurchases(otherBuyer))).toEqual([]);

    const redirect = await anon.get('/purchases', { headers: { accept: 'text/html' }, maxRedirects: 0 });
    expect(redirect.status()).toBe(302);
  });

  test('C4 billing with a seller the caller never paid shows "No billing details yet"', async () => {
    const res = await otherBuyer.raw.get(`/purchases/billing/${sellerId}`);
    expect(res.status()).toBe(200);
    expect(mainOf(await res.text())).toContain('No billing details yet');
  });

  // ---------------------------------------------------------------- C5 refunds

  test('C5 a full refund reported by Stripe revokes the purchase; the seller sees the refund on the charge', async () => {
    const chargeId = await pay(buyerId, P.refund);
    const intent = `pi_${compact('r')}`;
    await q('UPDATE charges SET payment_reference = ? WHERE id = ?', [intent, chargeId]);

    const res = await stripeEvent('charge.refunded', { id: `ch_${intent}`, object: 'charge', payment_intent: intent, amount_refunded: 900, amount: 900 });
    expect(res.status).toBe(201);
    expect((await chargeRow(chargeId)).refund_state).toBe('full');
    const purchase = (await purchasesOf(buyerId)).find((p: any) => p.charge_id === chargeId);
    expect(purchase.deleted_at).not.toBeNull();
    expect((await myPurchases(buyer)).map((p) => p.productName)).not.toContain(P.refund.name);

    const detail = await seller.get(`/api/charges/${chargeId}`);
    expect(JSON.stringify(detail)).toContain('stripe');
  });

  // ---------------------------------------------------------------- C6 subscriptions

  test('C6 a subscription renews, is set to cancel, and ends by webhooks; my purchases follows it', async () => {
    const chargeId = await pay(buyerId, P.sub);
    const ref = `sub_${compact('s')}`;
    const periodEnd = Math.floor(Date.now() / 1000) + 20 * 86400;
    const [ins] = (await db.query(
      `INSERT INTO subscriptions (payer_id, product_id, price_id, provider_id, first_charge_id, first_paid_charge_id, subscription_reference,
                                  status, current_period_end, cancel_at_period_end, owner_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, false, ?)`,
      [buyerId, P.sub.id, P.sub.priceId, providerId, chargeId, chargeId, ref, new Date(periodEnd * 1000), sellerId],
    )) as [{ insertId: number }, unknown];
    const subId = ins.insertId;
    await q('UPDATE purchases SET subscription_id = ? WHERE charge_id = ?', [subId, chargeId]);

    let line = (await myPurchases(buyer)).find((p) => p.subscription?.id === subId);
    expect(line).toMatchObject({ canCancel: true, canResume: false });

    const invoice = { id: `in_${compact('i')}`, object: 'invoice', billing_reason: 'subscription_cycle', amount_paid: 900, amount_due: 900, currency: 'usd', attempt_count: 1, payment_intent: `pi_${compact('n')}`, parent: { subscription_details: { subscription: ref } } };
    expect((await stripeEvent('invoice.paid', invoice)).status).toBe(201);
    const renewals = await q("SELECT * FROM charges WHERE subscription_id = ? AND kind = 'renewal'", [subId]);
    expect(renewals).toHaveLength(1);
    expect(renewals[0].status).toBe('paid');

    const sub = (status: string, cancelAtPeriodEnd: boolean) => ({
      id: ref, object: 'subscription', status, cancel_at_period_end: cancelAtPeriodEnd,
      items: { object: 'list', data: [{ id: 'si_x', object: 'subscription_item', current_period_end: periodEnd }] },
    });
    expect((await stripeEvent('customer.subscription.updated', sub('active', true))).status).toBe(201);
    line = (await myPurchases(buyer)).find((p) => p.subscription?.id === subId);
    expect(line).toMatchObject({ canCancel: false, canResume: true });

    expect((await stripeEvent('customer.subscription.deleted', sub('canceled', false))).status).toBe(201);
    const row = (await q('SELECT status, ended_at FROM subscriptions WHERE id = ?', [subId]))[0];
    expect(row.status).toBe('canceled');
    expect(row.ended_at).not.toBeNull();

    // Another payer can't touch it; the seller can see it.
    expect((await otherBuyer.raw.post(`/purchases/subscriptions/${subId}/cancel`, { headers: HX })).status()).toBe(404);
    expect((await seller.get(`/api/subscriptions/${subId}`)).subscription.id).toBe(subId);
  });

  // ---------------------------------------------------------------- C7 foreign owners

  test('C7 another seller sees none of this seller\'s providers, products, prices, charges or subscriptions', async () => {
    const [charge] = await q('SELECT id FROM charges WHERE owner_id = ? LIMIT 1', [sellerId]);
    const [sub] = await q('SELECT id FROM subscriptions WHERE owner_id = ? LIMIT 1', [sellerId]);
    for (const path of [
      `/api/providers/${providerId}`, `/api/products/${P.one.id}`, `/api/prices/${P.one.priceId}`,
      `/api/charges/${charge.id}`, `/api/subscriptions/${sub.id}`,
    ]) {
      expect((await otherSeller.raw.get(path)).status(), path).toBe(404);
    }
    for (const path of [`/providers/${providerId}`, `/products/${P.one.id}`, `/charges/${charge.id}`]) {
      expect((await otherSeller.raw.get(path, { headers: HX })).status(), path).toBe(404);
    }
    expect((await otherSeller.raw.put(`/api/providers/${providerId}`, { data: { secretKey: 'sk_hijack' } })).status()).toBe(404);
    expect((await otherSeller.get('/api/charges')).items ?? []).toEqual([]);
  });

  test('C7 the seller\'s pages render on both paths', async () => {
    for (const [path, heading] of [['/products', 'Products'], ['/prices', 'Prices'], ['/charges', 'Charges'], ['/subscriptions', 'Subscriptions'], ['/providers', 'Providers']]) {
      const full = await seller.raw.get(path);
      expect(full.status(), path).toBe(200);
      expect(mainOf(await full.text()), path).toContain(heading);
      expect((await seller.raw.get(path, { headers: HX })).status(), `${path} hx`).toBe(200);
    }
  });
});
