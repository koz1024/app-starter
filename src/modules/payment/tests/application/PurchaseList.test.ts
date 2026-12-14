import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PurchaseQuery } from '../../application/queries/PurchaseQuery';
import type { PurchaseStore } from '../../infrastructure/stores/PurchaseStore';
import type { ProductStore } from '../../infrastructure/stores/ProductStore';
import type { PriceStore } from '../../infrastructure/stores/PriceStore';
import { Purchase } from '../../domain/models/Purchase';
import { makePrice } from '../fixtures/Price.generated';
import { makeSubscription } from '../fixtures/Subscription.generated';
import { chargeItem, FakePriceStore, FakeProductStore, FakePurchaseStore, product } from '../fixtures/payment';

const OWNER = 6;
const OTHER_OWNER = 7;

describe('PurchaseQuery.listForPayer', () => {
  let products: FakeProductStore;
  let prices: FakePriceStore;
  let purchases: FakePurchaseStore;
  let query: PurchaseQuery;

  const purchase = (id: number, overrides: Partial<ConstructorParameters<typeof Purchase>[0]> = {}) => {
    purchases.purchases.push(new Purchase({
      id, payerId: 8, productId: 1, chargeId: id, priceId: 1, purchaseKey: `k${id}`, subscriptionId: null, ownerId: OWNER,
      createdAt: new Date(Date.UTC(2024, 0, id)), updatedAt: new Date(Date.UTC(2024, 0, id)),
      ...overrides,
    }));
    purchases.items.push(chargeItem({ id, chargeId: id, productId: overrides.productId ?? 1, priceId: overrides.priceId ?? 1, amount: `${id}.50` }));
  };

  beforeEach(() => {
    products = new FakeProductStore();
    prices = new FakePriceStore();
    purchases = new FakePurchaseStore();
    products.products.push(product({ id: 1, name: 'Pro plan', ownerId: OWNER }), product({ id: 2, name: 'Course', ownerId: OWNER }));
    prices.prices.push(
      makePrice({ id: 1, productId: 1, currencyCode: 'USD', billingInterval: 'month', billingIntervalCount: 1 }),
      makePrice({ id: 2, productId: 2, currencyCode: 'EUR' }),
    );
    query = new PurchaseQuery(purchases as unknown as PurchaseStore, products as unknown as ProductStore, prices as unknown as PriceStore);
  });

  it('lists purchases newest first, with the item amount, currency and billing label', async () => {
    purchase(1, { priceId: 2, productId: 2 });
    purchase(2);

    const list = await query.listForPayer(8, OWNER);

    assert.deepEqual(list.map((i) => i.purchaseId), [2, 1]);
    assert.equal(list[0].productName, 'Pro plan');
    assert.equal(list[0].amount, '2.50');
    assert.equal(list[0].currencyCode, 'USD');
    assert.equal(list[0].billingLabel, 'every month');
    assert.equal(list[1].billingLabel, null);
    assert.equal(list[1].currencyCode, 'EUR');
    assert.equal(list[1].subscription, null);
  });

  it('carries the subscription state of a subscription purchase', async () => {
    purchase(1, { subscriptionId: 5 });
    const end = new Date(Date.UTC(2024, 5, 1));
    purchases.subscriptions.push(makeSubscription({ id: 5, status: 'active', currentPeriodEnd: end, cancelAtPeriodEnd: true }));

    const [item] = await query.listForPayer(8, OWNER);

    assert.deepEqual(item.subscription, { id: 5, status: 'active', currentPeriodEnd: end, cancelAtPeriodEnd: true, endedAt: null });
  });

  it('does not list another payer\'s purchases or another owner\'s', async () => {
    purchase(1, { payerId: 9 });
    purchase(2, { ownerId: OTHER_OWNER });
    purchase(3);

    const list = await query.listForPayer(8, OWNER);

    assert.deepEqual(list.map((i) => i.purchaseId), [3]);
  });

  it('is empty for a payer with no purchases', async () => {
    assert.deepEqual(await query.listForPayer(8, OWNER), []);
  });
});
