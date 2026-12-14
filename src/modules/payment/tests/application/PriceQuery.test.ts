import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PriceQuery } from '../../application/queries/PriceQuery';
import type { PriceStore } from '../../infrastructure/stores/PriceStore';
import type { ProductStore } from '../../infrastructure/stores/ProductStore';
import { FakeProductStore, product } from '../fixtures/payment';
import { makePrice } from '../fixtures/Price.generated';
import type { Price } from '../../domain/models/Price';

function queryFor(...prices: Price[]): PriceQuery {
  const products = new FakeProductStore();
  products.products.push(product({ id: 1, name: 'Pro plan' }));
  const store = {
    findById: async (id: number) => prices.find((p) => p.id === id) ?? null,
    findByIds: async (ids: number[]) => prices.filter((p) => ids.includes(p.id)),
    findAll: async () => prices,
  } as unknown as PriceStore;
  return new PriceQuery(store, products as unknown as ProductStore);
}

describe('PriceQuery', () => {
  it('returns views with a display label and no entity behaviour', async () => {
    const [view] = await queryFor(makePrice({ id: 3, currencySymbol: '$', currencyCode: 'usd', currentPrice: '9.99' })).findViewsByIds([3]);

    assert.equal(view.id, 3);
    assert.equal(view.label, 'Pro plan — $9.99 USD (REGULAR)');
    assert.equal(view.productName, 'Pro plan');
    assert.equal(view.productId, 1);
  });

  it('labels a price whose product is not found by the price alone', async () => {
    const [view] = await queryFor(makePrice({ id: 3, productId: 404, currencySymbol: '$', currencyCode: 'USD', currentPrice: '9.99' })).findViewsByIds([3]);

    assert.equal(view.label, '$9.99 USD (REGULAR)');
    assert.equal(view.productName, null);
  });

  it('quotes the product the price belongs to', async () => {
    const quote = await queryFor(makePrice({ id: 3, productId: 1 })).quote(3, null);

    assert.equal(quote?.productId, 1);
  });

  it('quotes null for a price that does not exist', async () => {
    assert.equal(await queryFor().quote(1, null), null);
  });

  it('quotes the regular amount for a REGULAR price', async () => {
    const quote = await queryFor(makePrice({ id: 1, regularPrice: '20.00', currentPrice: '9.99' })).quote(1, null);

    assert.equal(quote?.amount, '20.00');
    assert.equal(quote?.remainingSeconds, null);
  });

  it('counts a COUNTDOWN price down from the moment checkout started', async () => {
    const price = makePrice({ id: 1, pricingType: 'COUNTDOWN', countdownSeconds: 600, currentPrice: '5.00', regularPrice: '10.00' });
    const query = queryFor(price);
    const now = new Date('2026-01-01T12:00:00Z');

    const fresh = await query.quote(1, null, now);
    assert.equal(fresh?.amount, '5.00');
    assert.equal(fresh?.remainingSeconds, 600);

    const midway = await query.quote(1, new Date('2026-01-01T11:55:00Z'), now);
    assert.equal(midway?.amount, '5.00');
    assert.equal(midway?.remainingSeconds, 300);

    const over = await query.quote(1, new Date('2026-01-01T11:45:00Z'), now);
    assert.equal(over?.amount, '10.00');
    assert.equal(over?.remainingSeconds, 0);
  });

  it('quotes the billing of a recurring price; the amount is the price before any trial', async () => {
    const quote = await queryFor(makePrice({
      id: 1, regularPrice: '30.00', currentPrice: '30.00', billingInterval: 'month', billingIntervalCount: 1, trialDays: 7,
    })).quote(1, null);

    assert.equal(quote?.amount, '30.00');
    assert.equal(quote?.billingInterval, 'month');
    assert.equal(quote?.billingIntervalCount, 1);
    assert.equal(quote?.trialDays, 7);
    assert.equal(quote?.billingLabel, 'every month · 7-day free trial');
  });

  it('quotes no billing for a one-time price', async () => {
    const quote = await queryFor(makePrice({ id: 1 })).quote(1, null);

    assert.equal(quote?.billingInterval, null);
    assert.equal(quote?.trialDays, null);
    assert.equal(quote?.billingLabel, null);
  });
});
