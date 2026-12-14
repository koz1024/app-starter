import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PaymentCustomerService } from '../../application/services/PaymentCustomerService';
import { PaymentCustomer } from '../../domain/models/PaymentCustomer';
import { makePaymentCustomer } from '../fixtures/PaymentCustomer.generated';
import type { PaymentCustomerStore } from '../../infrastructure/stores/PaymentCustomerStore';
import { testCredentials } from '../fixtures/credentials';

/** A store honouring the unique `customerKey` like the table: a repeat insert changes nothing. */
class FakeStore {
  customers: PaymentCustomer[] = [];
  inserts = 0;
  /** Another request creates the same customer just before this one inserts. */
  rival: PaymentCustomer | null = null;

  async findByKey(providerId: number, payerId: number) {
    return this.customers.find((c) => c.customerKey === PaymentCustomer.keyFor(providerId, payerId)) ?? null;
  }

  async insertIgnore(row: {
    payerId: number; providerId: number; customerKey: string; customerReference: string;
    paymentMethodReference: string | null; cardBrand: string | null; cardLast4: string | null; ownerId: number;
  }) {
    this.inserts += 1;
    if (this.rival) { this.customers.push(this.rival); this.rival = null; }
    if (this.customers.some((c) => c.customerKey === row.customerKey)) return;
    this.customers.push(makePaymentCustomer({ id: this.customers.length + 1, ...row }));
  }

  cards: { id: number; card: Record<string, string> }[] = [];
  async updateCard(id: number, card: Record<string, string>) { this.cards.push({ id, card }); }
}

const provider = { id: 2, ownerId: 6, type: { toString: () => 'Stripe' }, config: { toJSON: () => ({ secretKey: 'sk' }) } } as never;

function build(options: { createFails?: boolean; retrieve?: unknown } = {}) {
  const store = new FakeStore();
  const service = new PaymentCustomerService(store as unknown as PaymentCustomerStore, testCredentials());
  const created: number[] = [];
  const retrieved: string[] = [];
  (service as unknown as { stripe: unknown }).stripe = {
    createCustomer: async (_config: unknown, input: { payerId: number }) => {
      if (options.createFails) throw new Error('stripe down');
      created.push(input.payerId);
      return `cus_${created.length}`;
    },
    retrievePaymentMethod: async (_config: unknown, intent: string) => {
      retrieved.push(intent);
      if (options.retrieve instanceof Error) throw options.retrieve;
      return options.retrieve === undefined ? { paymentMethodReference: 'pm_1', brand: 'visa', last4: '4242' } : options.retrieve;
    },
  };
  return { store, service, created, retrieved };
}

describe('PaymentCustomerService.ensure', () => {
  it('creates the customer at the provider once and stores it under the provider-and-payer key', async () => {
    const { store, service, created } = build();

    const customer = await service.ensure(8, provider);

    assert.deepEqual(created, [8]);
    assert.equal(customer.customerReference, 'cus_1');
    assert.equal(customer.customerKey, '2:8');
    assert.equal(customer.ownerId, 6);
    assert.equal(store.customers.length, 1);
  });

  it('reuses the stored customer without calling the provider again', async () => {
    const { service, created } = build();

    const first = await service.ensure(8, provider);
    const second = await service.ensure(8, provider);

    assert.equal(second.id, first.id);
    assert.deepEqual(created, [8]);
  });

  it('keeps one customer per payer and provider', async () => {
    const { store, service } = build();

    await service.ensure(8, provider);
    await service.ensure(9, provider);

    assert.deepEqual(store.customers.map((c) => c.customerKey), ['2:8', '2:9']);
  });

  it('on a race returns the customer the other request stored, not a second one', async () => {
    const { store, service } = build();
    store.rival = makePaymentCustomer({ id: 7, payerId: 8, providerId: 2, customerKey: '2:8', customerReference: 'cus_rival' });

    const customer = await service.ensure(8, provider);

    assert.equal(customer.customerReference, 'cus_rival');
    assert.equal(store.customers.length, 1);
  });

  it('lets the provider\'s error through and stores nothing', async () => {
    const { store, service } = build({ createFails: true });

    await assert.rejects(() => service.ensure(8, provider), /stripe down/);
    assert.equal(store.customers.length, 0);
  });
});

describe('PaymentCustomerService.rememberCard', () => {
  it('stores the card of the payment on the payer\'s customer', async () => {
    const { store, service, retrieved } = build();
    await service.ensure(8, provider);

    await service.rememberCard(provider, 8, 'pi_1');

    assert.deepEqual(retrieved, ['pi_1']);
    assert.deepEqual(store.cards, [{ id: 1, card: { paymentMethodReference: 'pm_1', cardBrand: 'visa', cardLast4: '4242' } }]);
  });

  it('stores nothing for a payment that was not a card', async () => {
    const { store, service } = build({ retrieve: null });
    await service.ensure(8, provider);

    await service.rememberCard(provider, 8, 'pi_1');

    assert.deepEqual(store.cards, []);
  });

  it('never throws when the card can not be looked up', async () => {
    const { store, service } = build({ retrieve: new Error('stripe down') });
    await service.ensure(8, provider);

    await service.rememberCard(provider, 8, 'pi_1');

    assert.deepEqual(store.cards, []);
  });

  it('does nothing for a payer that has no customer yet', async () => {
    const { store, service, retrieved } = build();

    await service.rememberCard(provider, 8, 'pi_1');

    assert.deepEqual(retrieved, []);
    assert.deepEqual(store.cards, []);
  });
});
