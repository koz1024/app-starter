import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PurchaseQuery } from '../../application/queries/PurchaseQuery';
import { ProductQuery } from '../../application/queries/ProductQuery';
import type { PurchaseStore } from '../../infrastructure/stores/PurchaseStore';
import type { ProductStore } from '../../infrastructure/stores/ProductStore';
import { FakePriceStore, FakeProductStore, FakePurchaseStore, product } from '../fixtures/payment';
import type { PriceStore } from '../../infrastructure/stores/PriceStore';

const OWNER = 6;
const OTHER_OWNER = 7;

describe('PurchaseQuery', () => {
  let products: FakeProductStore;
  let purchases: FakePurchaseStore;
  let query: PurchaseQuery;

  const buy = async (payerId: number, productId: number, ownerId = OWNER, chargeId = productId) =>
    purchases.insertIgnore({ payerId, productId, chargeId, priceId: 1, purchaseKey: `${chargeId}:${productId}:${payerId}`, ownerId });

  beforeEach(() => {
    products = new FakeProductStore();
    purchases = new FakePurchaseStore();
    products.products.push(
      product({ id: 1, key: 'pro', ownerId: OWNER }),
      product({ id: 2, key: 'plus', ownerId: OWNER }),
      product({ id: 3, key: 'pro', ownerId: OTHER_OWNER }),
    );
    query = new PurchaseQuery(purchases as unknown as PurchaseStore, products as unknown as ProductStore, new FakePriceStore() as unknown as PriceStore);
  });

  describe('ownedProductIds', () => {
    it('lists the owner\'s products the payer bought', async () => {
      await buy(8, 1);
      await buy(8, 3, OTHER_OWNER);

      assert.deepEqual([...(await query.ownedProductIds(8, OWNER))], [1]);
    });
  });
});

describe('ProductQuery', () => {
  it('lists the owner\'s products as plain views', async () => {
    const products = new FakeProductStore();
    products.products.push(product({ id: 1, key: 'pro', ownerId: OWNER }), product({ id: 3, key: 'pro', ownerId: OTHER_OWNER }));

    const views = await new ProductQuery(products as unknown as ProductStore).listViews(OWNER);

    assert.deepEqual(views.map((v) => [v.id, v.key]), [[1, 'pro']]);
  });
});
