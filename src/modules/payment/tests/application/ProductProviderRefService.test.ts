import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ProductProviderRefService } from '../../application/services/ProductProviderRefService';
import { ProductProviderRef } from '../../domain/models/ProductProviderRef';
import { makeProductProviderRef } from '../fixtures/ProductProviderRef.generated';
import { FakeProductProviderRefStore } from '../fixtures/productRefs';
import { product } from '../fixtures/payment';
import type { ProductProviderRefStore } from '../../infrastructure/stores/ProductProviderRefStore';
import type { Provider } from '../../domain/models/Provider';
import { testCredentials } from '../fixtures/credentials';

const provider = { id: 3, type: { toString: () => 'Stripe' }, config: { toJSON: () => ({ secretKey: 'sk' }) } } as unknown as Provider;

function build() {
  const store = new FakeProductProviderRefStore();
  const service = new ProductProviderRefService(store as unknown as ProductProviderRefStore, testCredentials());
  const created: { name: string; description: string | null }[] = [];
  (service as unknown as { stripe: unknown }).stripe = {
    createProduct: async (_config: unknown, input: { name: string; description: string | null }) => {
      created.push(input);
      return `prod_${created.length}`;
    },
  };
  return { store, service, created };
}

describe('ProductProviderRefService.ensure', () => {
  it('creates the provider product from the name and description and stores its reference', async () => {
    const { store, service, created } = build();

    const reference = await service.ensure(product({ id: 7, name: 'Pro', description: 'All of it' }), provider);

    assert.equal(reference, 'prod_1');
    assert.deepEqual(created, [{ name: 'Pro', description: 'All of it' }]);
    assert.equal(store.productProviderRefs[0].refKey, '3:7');
  });

  it('reuses the stored reference and does not push a changed name to the provider', async () => {
    const { service, created } = build();
    await service.ensure(product({ id: 7, name: 'Pro' }), provider);

    const reference = await service.ensure(product({ id: 7, name: 'Pro renamed' }), provider);

    assert.equal(reference, 'prod_1');
    assert.equal(created.length, 1);
  });

  it('keeps one reference per provider and product', async () => {
    const { service, created } = build();
    await service.ensure(product({ id: 7 }), provider);
    await service.ensure(product({ id: 8 }), provider);

    assert.equal(created.length, 2);
  });

  it('returns the winner\'s reference when another request stored one first', async () => {
    const { store, service } = build();
    store.racedRows = [makeProductProviderRef({ id: 1, providerId: 3, productId: 7, refKey: ProductProviderRef.keyFor(3, 7), productReference: 'prod_winner' })];

    const reference = await service.ensure(product({ id: 7 }), provider);

    assert.equal(reference, 'prod_winner');
    assert.equal(store.productProviderRefs.length, 1);
  });
});
