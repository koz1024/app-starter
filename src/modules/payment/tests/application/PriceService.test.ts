import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PriceService } from '../../application/services/PriceService';
import { makePrice } from '../fixtures/Price.generated';
import { FakePriceStore, FakeProductStore, FIXTURE_OWNER_ID, product } from '../fixtures/payment';
import { FakeProviderStore, makeProvider } from '../fixtures/Provider.generated';
import type { PriceStore } from '../../infrastructure/stores/PriceStore';
import type { ProviderStore } from '../../infrastructure/stores/ProviderStore';
import type { ProductStore } from '../../infrastructure/stores/ProductStore';

describe('PriceService', () => {
  let prices: FakePriceStore;
  let providers: FakeProviderStore;
  let products: FakeProductStore;
  let service: PriceService;

  beforeEach(() => {
    prices = new FakePriceStore();
    providers = new FakeProviderStore();
    products = new FakeProductStore();
    products.products.push(product({ id: 1, ownerId: FIXTURE_OWNER_ID }), product({ id: 2, key: 'plus', ownerId: FIXTURE_OWNER_ID }), product({ id: 9, key: 'theirs', ownerId: 99 }));
    providers.providers.push(makeProvider({ id: 1, ownerId: FIXTURE_OWNER_ID }));
    service = new PriceService(
      prices as unknown as PriceStore,
      providers as unknown as ProviderStore,
      products as unknown as ProductStore,
    );
  });

  it('creates a price for a provider owned by the same user', async () => {
    const price = await service.create({
      productId: 1,
      providerId: 1,
      currentPrice: '9.99',
      regularPrice: '19.99',
      currencyCode: 'USD',
      currencySymbol: '$',
      ownerId: FIXTURE_OWNER_ID,
    });
    assert.equal(price.currentPrice.toString(), '9.99');
  });

  it('rejects a provider owned by someone else', async () => {
    providers.providers.push(makeProvider({ id: 2, ownerId: 99 }));
    await assert.rejects(
      () => service.create({
        productId: 1,
        providerId: 2,
          currentPrice: '9.99',
        regularPrice: '19.99',
        currencyCode: 'USD',
        currencySymbol: '$',
        ownerId: FIXTURE_OWNER_ID,
      }),
      NotFoundException,
    );
  });

  it('updates the regular price', async () => {
    prices.prices.push(makePrice({ id: 3, ownerId: FIXTURE_OWNER_ID, providerId: 1 }));
    const updated = await service.update(3, { regularPrice: '25.00' }, FIXTURE_OWNER_ID);
    assert.equal(updated.regularPrice.toString(), '25.00');
  });

  it('refuses a price without a product of the owner: 400 "Product #<id> not found"', async () => {
    const base = { providerId: 1, currentPrice: '9.99', regularPrice: '19.99', currencyCode: 'USD', currencySymbol: '$', ownerId: FIXTURE_OWNER_ID };
    for (const productId of [404, 9, 0]) {
      await assert.rejects(
        () => service.create({ ...base, productId }),
        (e: Error) => e instanceof BadRequestException && e.message === `Product #${productId} not found`,
      );
    }
    assert.equal(prices.prices.length, 0);
  });

  it('keeps the product it was created with, and shows it in the price', async () => {
    const price = await service.create({
      productId: 2, providerId: 1, currentPrice: '9.99', regularPrice: '19.99', currencyCode: 'USD', currencySymbol: '$',
      ownerId: FIXTURE_OWNER_ID,
    });
    assert.equal(price.productId, 2);
    assert.equal(price.toJSON().productId, 2);
  });

  it('moves a price to another product of its owner', async () => {
    prices.prices.push(makePrice({ id: 3, ownerId: FIXTURE_OWNER_ID, providerId: 1, productId: 1 }));
    const moved = await service.update(3, { productId: 2 }, FIXTURE_OWNER_ID);
    assert.equal(moved.productId, 2);
  });

  it('refuses to move a price to another owner\'s product, or a missing one, with a 400', async () => {
    prices.prices.push(makePrice({ id: 3, ownerId: FIXTURE_OWNER_ID, providerId: 1, productId: 1 }));
    await assert.rejects(() => service.update(3, { productId: 9 }, FIXTURE_OWNER_ID), BadRequestException);
    await assert.rejects(() => service.update(3, { productId: 404 }, FIXTURE_OWNER_ID), BadRequestException);
    assert.equal(prices.prices[0].productId, 1);
  });

  it('checks the product against the price\'s owner when an admin edits it', async () => {
    prices.prices.push(makePrice({ id: 3, ownerId: FIXTURE_OWNER_ID, providerId: 1, productId: 1 }));
    await assert.rejects(() => service.update(3, { productId: 9 }, undefined), BadRequestException);
    assert.equal((await service.update(3, { productId: 2 }, undefined)).productId, 2);
  });

  it('leaves the product alone when an edit does not name one', async () => {
    prices.prices.push(makePrice({ id: 3, ownerId: FIXTURE_OWNER_ID, providerId: 1, productId: 2 }));
    assert.equal((await service.update(3, { regularPrice: '30.00' }, FIXTURE_OWNER_ID)).productId, 2);
  });

  describe('recurring prices', () => {
    const base = {
      productId: 1, providerId: 1, currentPrice: '9.99', regularPrice: '19.99',
      currencyCode: 'USD', currencySymbol: '$', ownerId: FIXTURE_OWNER_ID,
    };

    it('creates a recurring price with a trial', async () => {
      const price = await service.create({ ...base, billingInterval: 'month', billingIntervalCount: 1, trialDays: 7 });
      assert.equal(price.billingInterval, 'month');
      assert.equal(price.trialDays, 7);
    });

    it("rejects a countdown price with a trial: A countdown or expiring price can't have a free trial", async () => {
      await assert.rejects(
        () => service.create({
          ...base, pricingType: 'COUNTDOWN', countdownSeconds: 60,
          billingInterval: 'month', billingIntervalCount: 1, trialDays: 7,
        }),
        (e: Error) => e instanceof BadRequestException && /can't have a free trial/.test(e.message),
      );
    });

    it('rejects an interval over 3 years as a 400', async () => {
      await assert.rejects(
        () => service.create({ ...base, billingInterval: 'year', billingIntervalCount: 4 }),
        BadRequestException,
      );
    });

    it('turns a recurring price back into a one-time one on update', async () => {
      const price = await service.create({ ...base, billingInterval: 'month', billingIntervalCount: 1, trialDays: 7 });
      const updated = await service.update(price.id, { billingInterval: null, billingIntervalCount: null, trialDays: null });
      assert.equal(updated.isRecurring(), false);
      assert.equal(updated.trialDays, null);
    });

    it('rejects adding a trial to a countdown price on update', async () => {
      const price = await service.create({ ...base, pricingType: 'COUNTDOWN', countdownSeconds: 60, billingInterval: 'month', billingIntervalCount: 1 });
      await assert.rejects(() => service.update(price.id, { trialDays: 7 }), BadRequestException);
    });
  });
});
