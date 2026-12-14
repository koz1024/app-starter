import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { CheckoutService } from '../../application/services/CheckoutService';
import { CHARGE_CREATED, type ChargeCreated } from '../../application/events/ChargeEvents';
import { makeCharge } from '../fixtures/Charge.generated';
import { RecordingEventBus } from '../../../../shared/events/tests/RecordingEventBus';
import type { Charge } from '../../domain/models/Charge';
import { Purchase } from '../../domain/models/Purchase';
import type { Product } from '../../domain/models/Product';
import { ProductService } from '../../application/services/ProductService';
import { PurchaseQuery } from '../../application/queries/PurchaseQuery';
import type { ProductStore } from '../../infrastructure/stores/ProductStore';
import type { PriceStore } from '../../infrastructure/stores/PriceStore';
import type { PurchaseStore } from '../../infrastructure/stores/PurchaseStore';
import { chargeItem, FakePriceStore, FakeProductStore, FakePurchaseStore, product } from '../fixtures/payment';
import { testCredentials } from '../fixtures/credentials';

/** A price the fake `PriceService` knows; `amount` may depend on when this customer's countdown for it began. */
interface PriceSpec {
  productId: number;
  providerId?: number;
  currencyCode?: string;
  amount: string | ((startedAt: Date | null) => string);
  /** A recurring price: its interval, the free trial days and what it bills each period. */
  recurring?: { interval: string; count: number; trialDays?: number | null; regular: string };
}

interface Options {
  /** A pending charge for the same context and price that the customer already has. */
  existing?: Charge | null;
  /** Further pending charges of the context, after `existing` (oldest first). */
  alsoPending?: Charge[];
  /** Prices besides the main price 4 (product 7, provider 2, USD). */
  prices?: Record<number, PriceSpec>;
  /** What the price is worth now, as `effectiveAmount` answers (the countdown moves it). */
  liveAmount?: string;
  /** The product the price belongs to; none of the owner's products by default. */
  products?: Product[];
  /** What the payer has already bought. */
  bought?: { productId: number }[];
}

const PRODUCT = product({ id: 7, key: 'pro', name: 'Pro plan', description: 'Everything unlocked', ownerId: 6 });

function build(options: Options = {}) {
  const bus = new RecordingEventBus();
  const recorded: Charge[] = [];
  const itemsByCharge = new Map<number, { priceId: number; productId: number; amount: string; position: number }[]>();
  const checkouts: Record<string, any>[] = [];
  const customersEnsured: { payerId: number; provider: unknown }[] = [];
  const events: { chargeId: number; type: string; payload: Record<string, any> }[] = [];
  const pending = [...(options.existing ? [options.existing] : []), ...(options.alsoPending ?? [])];
  const chargeService = {
    findPendingByContext: async () => pending,
    record: async (input: Record<string, any>, items: { priceId: number; productId: number; amount: string; position: number }[]) => {
      const charge = makeCharge({
        id: 100 + recorded.length, contextType: input.contextType, contextId: input.contextId, metadata: input.metadata,
        payerId: input.payerId, priceId: input.priceId, providerId: input.providerId, amount: input.amount,
        currencyCode: input.currencyCode, ownerId: input.ownerId, status: 'pending',
      });
      recorded.push(charge);
      itemsByCharge.set(charge.id, items);
      return charge;
    },
    itemsOf: async (chargeId: number) => (itemsByCharge.get(chargeId) ?? [{ priceId: 4, productId: 7, amount: '19.99', position: 0 }])
      .map((item, i) => chargeItem({ id: i + 1, chargeId, ...item })),
    itemsOfCharges: async (chargeIds: number[]) => chargeIds.flatMap((chargeId) => {
      const charge = pending.find((c) => c.id === chargeId);
      const items = itemsByCharge.get(chargeId)
        ?? [{ priceId: charge?.priceId ?? 4, productId: 7, amount: charge?.amount.toString() ?? '19.99', position: 0 }];
      return items.map((item, i) => chargeItem({ id: chargeId * 10 + i, chargeId, ...item }));
    }),
    setProviderReference: async () => undefined,
  };
  const specs: Record<number, PriceSpec> = {
    4: { productId: 7, providerId: 2, currencyCode: 'USD', amount: options.liveAmount ?? '19.99' },
    ...options.prices,
  };
  const startedAts: Array<[number, Date | null]> = [];
  const priceOf = (id: number) => {
    const spec = specs[id];
    if (!spec) throw new NotFoundException(`Price #${id} not found`);
    const money = (amount: string) => ({ toString: () => amount, toCents: () => Math.round(parseFloat(amount) * 100) });
    const live = (startedAt: Date | null) => {
      startedAts.push([id, startedAt]);
      return money(typeof spec.amount === 'function' ? spec.amount(startedAt) : spec.amount);
    };
    const recurring = spec.recurring;
    return {
      id, productId: spec.productId, providerId: spec.providerId ?? 2, currencyCode: spec.currencyCode ?? 'USD',
      effectiveAmount: (_now: Date, startedAt: Date | null) => live(startedAt),
      firstPaymentAmount: (_now: Date, startedAt: Date | null) => (recurring?.trialDays ? money('0.00') : live(startedAt)),
      isRecurring: () => recurring !== undefined,
      billingInterval: recurring?.interval ?? null,
      billingIntervalCount: recurring?.count ?? null,
      trialDays: recurring?.trialDays ?? null,
      regularPrice: money(recurring?.regular ?? '0.00'),
    };
  };
  const productStore = new FakeProductStore();
  productStore.products.push(...(options.products ?? [PRODUCT]));
  const purchaseStore = new FakePurchaseStore();
  for (const [i, bought] of (options.bought ?? []).entries()) {
    purchaseStore.purchases.push(new Purchase({
      id: i + 1, payerId: 8, productId: bought.productId, chargeId: 1, priceId: 4, purchaseKey: `1:${bought.productId}`, subscriptionId: null,
      ownerId: 6, createdAt: new Date(), updatedAt: new Date(),
    }));
  }
  const service = new CheckoutService(
    chargeService as never,
    { append: async (chargeId: number, type: string, payload: Record<string, unknown>) => { events.push({ chargeId, type, payload }); } } as never,
    { findById: async () => ({ type: { toString: () => 'Stripe' }, config: { toJSON: () => ({}) } }) } as never,
    { findById: async (id: number) => priceOf(id) } as never,
    new ProductService(productStore as unknown as ProductStore, new FakePriceStore() as unknown as PriceStore),
    new PurchaseQuery(purchaseStore as unknown as PurchaseStore, productStore as unknown as ProductStore, new FakePriceStore() as unknown as PriceStore),
    bus,
    {
      ensure: async (payerId: number, provider: unknown) => {
        customersEnsured.push({ payerId, provider });
        return { customerReference: 'cus_8' };
      },
    } as never, testCredentials(),
  );
  // The real Stripe gateway would call the network.
  (service as unknown as { stripe: unknown }).stripe = {
    createCheckout: async (_config: unknown, request: Record<string, any>) => {
      checkouts.push(request);
      return { kind: 'redirect', redirectUrl: 'https://pay.test', providerReference: 'cs_1' };
    },
  };
  return { bus, service, recorded, itemsByCharge, checkouts, events, startedAts, customersEnsured };
}

const start = (service: CheckoutService, addOnPriceIds?: number[]) => service.start({
  context: { type: 'order', id: 12, metadata: { orderId: 2 } },
  payerId: 8, ownerId: 6, priceId: 4, successUrl: 'https://x/ok', cancelUrl: 'https://x/no',
  ...(addOnPriceIds ? { addOnPriceIds } : {}),
});

describe('CheckoutService publishes payment.charge.created', () => {
  it('publishes it for a new charge, with the context the asking module gave', async () => {
    const { bus, service } = build();

    const { charge } = await start(service);

    const [created] = bus.ofType<ChargeCreated>(CHARGE_CREATED);
    assert.deepEqual(created.payload, {
      chargeId: charge.id, contextType: 'order', contextId: 12, metadata: { orderId: 2 },
      payerId: 8, priceId: 4, amount: '19.99', currencyCode: 'USD', ownerId: 6, kind: 'checkout', subscriptionId: null,
      items: [{ priceId: 4, productId: 7, amount: '19.99' }],
    });
    assert.equal(bus.ofType(CHARGE_CREATED).length, 1);
  });

  it('publishes nothing when a pending charge for the same price is reused', async () => {
    const existing = makeCharge({
      id: 50, contextType: 'order', contextId: 12, priceId: 4, amount: '19.99', currencyCode: 'USD', status: 'pending',
    });
    const { bus, service, recorded } = build({ existing, liveAmount: '19.99' });

    const { charge } = await start(service);

    assert.equal(charge.id, 50);
    assert.equal(recorded.length, 0);
    assert.equal(bus.published.length, 0);
  });

  it('publishes it again for the superseding charge when the price changed', async () => {
    const existing = makeCharge({
      id: 50, contextType: 'order', contextId: 12, priceId: 4, amount: '29.99', currencyCode: 'USD', status: 'pending',
    });
    const { bus, service } = build({ existing, liveAmount: '19.99' });

    const { charge } = await start(service);

    assert.notEqual(charge.id, 50);
    const [created] = bus.ofType<ChargeCreated>(CHARGE_CREATED);
    assert.equal(created.payload.chargeId, charge.id);
    assert.equal(created.payload.amount, '19.99');
  });
});

describe('CheckoutService: products and purchases', () => {
  it('creates the charge with exactly one item: the price\'s product at position 0', async () => {
    const { service, itemsByCharge } = build();

    const { charge } = await start(service);

    assert.deepEqual(itemsByCharge.get(charge.id), [{ priceId: 4, productId: 7, amount: '19.99', position: 0 }]);
  });

  it('names the checkout line item after the product, with its description', async () => {
    const { service, checkouts } = build();

    await start(service);

    assert.equal(checkouts.length, 1);
    assert.deepEqual(checkouts[0].lineItems, [{ name: 'Pro plan', description: 'Everything unlocked', amountCents: 1999 }]);
  });

  it('passes no description for a product that has none', async () => {
    const { service, checkouts } = build({ products: [product({ id: 7, key: 'pro', name: 'Pro plan', description: null, ownerId: 6 })] });

    await start(service);

    assert.deepEqual(checkouts[0].lineItems, [{ name: 'Pro plan', description: null, amountCents: 1999 }]);
  });

  it('refuses with 409 "You already own this product" when the payer bought the product, and starts nothing', async () => {
    const { service, recorded, checkouts, bus } = build({ bought: [{ productId: 7 }] });

    await assert.rejects(
      () => start(service),
      (e: Error) => e instanceof ConflictException && e.message === 'You already own this product',
    );

    assert.equal(recorded.length, 0);
    assert.equal(checkouts.length, 0);
    assert.equal(bus.published.length, 0);
  });

  it('refuses an owned product even when a pending charge for it is waiting', async () => {
    const existing = makeCharge({ id: 50, contextType: 'order', contextId: 12, priceId: 4, amount: '19.99', status: 'pending' });
    const { service, checkouts } = build({ existing, bought: [{ productId: 7 }] });

    await assert.rejects(() => start(service), ConflictException);
    assert.equal(checkouts.length, 0);
  });

  it('sells a product the payer does not own even if they own another one', async () => {
    const { service, recorded } = build({ bought: [{ productId: 99 }] });

    await start(service);

    assert.equal(recorded.length, 1);
  });

  it('answers 404 "Product #<id> not found" when the price\'s product is gone', async () => {
    const { service } = build({ products: [] });

    await assert.rejects(
      () => start(service),
      (e: Error) => e instanceof NotFoundException && e.message === 'Product #7 not found',
    );
  });

  it('supersedes a reused pending charge whose price has moved to another product, and sells the new product', async () => {
    const existing = makeCharge({ id: 50, contextType: 'order', contextId: 12, priceId: 4, amount: '19.99', currencyCode: 'USD', status: 'pending' });
    const { service, itemsByCharge, recorded, bus, checkouts } = build({ existing });
    // The pending charge was made when price 4 still belonged to product 3.
    itemsByCharge.set(50, [{ priceId: 4, productId: 3, amount: '19.99', position: 0 }]);

    const { charge } = await start(service);

    assert.notEqual(charge.id, 50);
    assert.equal(recorded.length, 1);
    assert.deepEqual(itemsByCharge.get(charge.id), [{ priceId: 4, productId: 7, amount: '19.99', position: 0 }]);
    assert.equal(bus.ofType(CHARGE_CREATED).length, 1);
    assert.equal(checkouts[0].chargeId, charge.id);
  });

  it('still reuses a pending charge whose item is of the price\'s current product', async () => {
    const existing = makeCharge({ id: 50, contextType: 'order', contextId: 12, priceId: 4, amount: '19.99', currencyCode: 'USD', status: 'pending' });
    const { service, itemsByCharge, recorded } = build({ existing });
    itemsByCharge.set(50, [{ priceId: 4, productId: 7, amount: '19.99', position: 0 }]);

    const { charge } = await start(service);

    assert.equal(charge.id, 50);
    assert.equal(recorded.length, 0);
  });
});

describe('CheckoutService: add-ons, the order addon', () => {
  const PACK = product({ id: 8, key: 'pack', name: 'Printable pack', description: null, ownerId: 6 });
  const ADD_ON: PriceSpec = { productId: 8, providerId: 2, currencyCode: 'USD', amount: '4.99' };
  const withPack = { products: [PRODUCT, PACK], prices: { 5: ADD_ON } };
  const BOTH = [
    { priceId: 4, productId: 7, amount: '19.99', position: 0 },
    { priceId: 5, productId: 8, amount: '4.99', position: 1 },
  ];
  const pendingCharge = (id: number, priceId: number, amount: string, createdAt = new Date('2026-01-01T00:00:00Z')) =>
    makeCharge({ id, contextType: 'order', contextId: 12, priceId, amount, currencyCode: 'USD', status: 'pending', createdAt });

  it('creates one charge for both products: the main price, the total, and two items in order', async () => {
    const { service, recorded, itemsByCharge } = build(withPack);

    const { charge } = await start(service, [5]);

    assert.equal(recorded.length, 1);
    assert.equal(charge.priceId, 4);
    assert.equal(charge.amount.toString(), '24.98');
    assert.deepEqual(itemsByCharge.get(charge.id), BOTH);
  });

  it('sends one Stripe line item per product, in position order, each at its own amount', async () => {
    const { service, checkouts } = build(withPack);

    await start(service, [5]);

    assert.deepEqual(checkouts[0].lineItems, [
      { name: 'Pro plan', description: 'Everything unlocked', amountCents: 1999 },
      { name: 'Printable pack', description: null, amountCents: 499 },
    ]);
  });

  it('sends a single line item when the addon is not ticked', async () => {
    const { service, checkouts } = build(withPack);

    await start(service, []);
    await start(service);

    assert.equal(checkouts.length, 2);
    for (const checkout of checkouts) assert.equal(checkout.lineItems.length, 1);
  });

  it('records the created event with the total and every item, and publishes payment.charge.created with them', async () => {
    const { service, events, bus } = build(withPack);

    const { charge } = await start(service, [5]);

    const created = events.find((e) => e.type === 'created');
    assert.deepEqual(created?.payload, {
      amount: '24.98',
      items: [{ priceId: 4, productId: 7, amount: '19.99' }, { priceId: 5, productId: 8, amount: '4.99' }],
    });
    const [published] = bus.ofType<ChargeCreated>(CHARGE_CREATED);
    assert.equal(published.payload.chargeId, charge.id);
    assert.equal(published.payload.amount, '24.98');
    assert.equal(published.payload.priceId, 4);
    assert.deepEqual(published.payload.items, [
      { priceId: 4, productId: 7, amount: '19.99' }, { priceId: 5, productId: 8, amount: '4.99' },
    ]);
  });

  it('reuses a pending charge only when its items match: same prices in the same order at the same amounts', async () => {
    const existing = pendingCharge(50, 4, '24.98');
    const { service, recorded, itemsByCharge, bus } = build({ ...withPack, existing });
    itemsByCharge.set(50, BOTH);

    const { charge } = await start(service, [5]);

    assert.equal(charge.id, 50);
    assert.equal(recorded.length, 0);
    assert.equal(bus.published.length, 0);
  });

  it('ticking the addon after a checkout without it creates the other set, and marks it as superseding', async () => {
    const existing = pendingCharge(50, 4, '19.99');
    const { service, recorded, itemsByCharge, events } = build({ ...withPack, existing });

    const { charge } = await start(service, [5]);

    assert.notEqual(charge.id, 50);
    assert.equal(recorded.length, 1);
    assert.deepEqual(itemsByCharge.get(charge.id), BOTH);
    assert.equal(events.find((e) => e.type === 'created')?.payload.superseded, true);
  });

  it('unticking the addon after a checkout with it creates the single-item charge, not a reuse of the pair', async () => {
    const existing = pendingCharge(50, 4, '24.98');
    const { service, recorded, itemsByCharge, checkouts } = build({ ...withPack, existing });
    itemsByCharge.set(50, BOTH);

    const { charge } = await start(service, []);

    assert.notEqual(charge.id, 50);
    assert.equal(recorded.length, 1);
    assert.deepEqual(itemsByCharge.get(charge.id), [{ priceId: 4, productId: 7, amount: '19.99', position: 0 }]);
    assert.equal(checkouts[0].chargeId, charge.id);
  });

  it('toggling back reuses the older pending charge of that set instead of creating a third', async () => {
    const single = pendingCharge(50, 4, '19.99', new Date('2026-01-01T00:00:00Z'));
    const pair = pendingCharge(51, 4, '24.98', new Date('2026-01-01T00:01:00Z'));
    const { service, recorded, itemsByCharge } = build({ ...withPack, existing: single, alsoPending: [pair] });
    itemsByCharge.set(51, BOTH);

    assert.equal((await start(service, [5])).charge.id, 51);
    assert.equal((await start(service)).charge.id, 50);
    assert.equal(recorded.length, 0);
  });

  it('does not reuse a pending pair whose add-on amount has moved since', async () => {
    const existing = pendingCharge(50, 4, '24.98');
    const { service, recorded, itemsByCharge } = build({
      products: [PRODUCT, PACK], prices: { 5: { ...ADD_ON, amount: '3.99' } }, existing,
    });
    itemsByCharge.set(50, BOTH);

    const { charge } = await start(service, [5]);

    assert.notEqual(charge.id, 50);
    assert.equal(recorded.length, 1);
    assert.equal(charge.amount.toString(), '23.98');
  });

  it('gives each price its own countdown start: the oldest pending charge of the context that holds that price', async () => {
    const first = pendingCharge(50, 4, '19.99', new Date('2026-01-01T00:00:00Z'));
    const second = pendingCharge(51, 4, '24.98', new Date('2026-01-01T00:05:00Z'));
    const countdown = (cheap: string, regular: string) => (startedAt: Date | null) => (startedAt ? cheap : regular);
    const { service, itemsByCharge, startedAts } = build({
      products: [PRODUCT, PACK],
      existing: first,
      alsoPending: [second],
      prices: { 4: { productId: 7, amount: countdown('9.99', '19.99') }, 5: { ...ADD_ON, amount: countdown('2.99', '4.99') } },
    });
    itemsByCharge.set(51, BOTH);

    await start(service, [5]);

    // Price 4 began with the oldest charge holding it (50); price 5 only with charge 51.
    assert.deepEqual(startedAts, [
      [4, first.createdAt],
      [5, second.createdAt],
    ]);
  });

  it('starts a price\'s countdown from nothing when no pending charge holds it', async () => {
    const existing = pendingCharge(50, 4, '19.99');
    const { service, startedAts } = build({ ...withPack, existing });

    await start(service, [5]);

    assert.deepEqual(startedAts, [[4, existing.createdAt], [5, null]]);
  });

  it('refuses 400 "All items of a checkout must use the same provider and currency" for another provider, and starts nothing', async () => {
    const { service, recorded, checkouts, bus } = build({
      products: [PRODUCT, PACK], prices: { 5: { ...ADD_ON, providerId: 3 } },
    });

    await assert.rejects(
      () => start(service, [5]),
      (e: Error) => e instanceof BadRequestException && e.message === 'All items of a checkout must use the same provider and currency',
    );

    assert.equal(recorded.length, 0);
    assert.equal(checkouts.length, 0);
    assert.equal(bus.published.length, 0);
  });

  it('refuses another currency the same way', async () => {
    const { service, recorded } = build({
      products: [PRODUCT, PACK], prices: { 5: { ...ADD_ON, currencyCode: 'EUR' } },
    });

    await assert.rejects(() => start(service, [5]), BadRequestException);
    assert.equal(recorded.length, 0);
  });

  it('refuses 409 when the payer already owns the add-on product, and starts nothing', async () => {
    const { service, recorded, checkouts } = build({ ...withPack, bought: [{ productId: 8 }] });

    await assert.rejects(
      () => start(service, [5]),
      (e: Error) => e instanceof ConflictException && e.message === 'You already own this product',
    );

    assert.equal(recorded.length, 0);
    assert.equal(checkouts.length, 0);
  });
});

describe('CheckoutService: saved cards and one-click', () => {
  it('gives the checkout the payer\'s customer at the price\'s provider', async () => {
    const { service, checkouts, customersEnsured } = build();

    await start(service);

    assert.equal(customersEnsured.length, 1);
    assert.equal(customersEnsured[0].payerId, 8);
    assert.equal(checkouts[0].customerReference, 'cus_8');
  });

  it('starts the main price\'s countdown at the given moment instead of looking for a pending charge', async () => {
    const shownAt = new Date('2024-01-01T10:00:00Z');
    const existing = makeCharge({
      id: 50, contextType: 'order', contextId: 12, priceId: 4, amount: '19.99', currencyCode: 'USD', status: 'pending',
    });
    const { service, startedAts } = build({ existing });

    await service.start({
      context: { type: 'order', id: 12 }, payerId: 8, ownerId: 6, priceId: 4,
      countdownStartedAt: shownAt, successUrl: 'https://x/ok', cancelUrl: 'https://x/no',
    });

    assert.deepEqual(startedAts, [[4, shownAt]]);
  });

  it('does not go on with an undecided one-click charge as if it were a Checkout', async () => {
    const existing = makeCharge({
      id: 50, contextType: 'order', contextId: 12, priceId: 4, amount: '19.99', currencyCode: 'USD',
      status: 'pending', kind: 'off_session',
    });
    const { service, recorded } = build({ existing, liveAmount: '19.99' });

    const { charge } = await start(service);

    assert.notEqual(charge.id, 50);
    assert.equal(recorded.length, 1);
    assert.equal(charge.kind, 'checkout');
  });
});

describe('CheckoutService.start for a recurring main price', () => {
  const recurring = (extra: Partial<NonNullable<PriceSpec['recurring']>> = {}) =>
    ({ interval: 'month', count: 1, regular: '30.00', ...extra });

  it('asks the gateway for a subscription with the regular amount, the interval and the saved customer', async () => {
    const { service, checkouts } = build({ prices: { 4: { productId: 7, amount: '30.00', recurring: recurring() } } });

    await start(service);

    assert.deepEqual(checkouts[0].subscription, {
      interval: 'month', intervalCount: 1, regularAmountCents: 3000, trialDays: null, firstPaymentDiscountCents: 0,
    });
    assert.equal(checkouts[0].customerReference, 'cus_8');
  });

  it('applies the trial days and charges nothing now', async () => {
    const { service, checkouts, itemsByCharge, recorded } = build({
      prices: { 4: { productId: 7, amount: '30.00', recurring: recurring({ trialDays: 7 }) } },
    });

    await start(service);

    assert.equal(checkouts[0].subscription.trialDays, 7);
    assert.equal(checkouts[0].subscription.firstPaymentDiscountCents, 0);
    assert.equal(itemsByCharge.get(recorded[0].id)![0].amount, '0.00');
    assert.equal(recorded[0].amount.toString(), '0.00');
  });

  it('discounts only the first payment when the live price is below the regular one', async () => {
    const { service, checkouts, recorded } = build({ prices: { 4: { productId: 7, amount: '20.00', recurring: recurring() } } });

    await start(service);

    assert.equal(checkouts[0].subscription.regularAmountCents, 3000);
    assert.equal(checkouts[0].subscription.firstPaymentDiscountCents, 1000);
    assert.equal(recorded[0].amount.toString(), '20.00');
  });

  it('refuses add-ons on a free-trial subscription: 400 A free-trial subscription can\'t include add-ons', async () => {
    const { service } = build({
      prices: {
        4: { productId: 7, amount: '30.00', recurring: recurring({ trialDays: 7 }) },
        5: { productId: 8, amount: '5.00' },
      },
      products: [PRODUCT, product({ id: 8, key: 'extra', name: 'Extra', ownerId: 6 })],
    });

    await assert.rejects(() => start(service, [5]), (error: unknown) =>
      error instanceof BadRequestException && error.message === "A free-trial subscription can't include add-ons");
  });

  it('refuses a recurring add-on: 400 Add-ons must be one-time prices', async () => {
    const { service } = build({
      prices: {
        4: { productId: 7, amount: '30.00', recurring: recurring() },
        5: { productId: 8, amount: '5.00', recurring: recurring({ regular: '5.00' }) },
      },
      products: [PRODUCT, product({ id: 8, key: 'extra', name: 'Extra', ownerId: 6 })],
    });

    await assert.rejects(() => start(service, [5]), (error: unknown) =>
      error instanceof BadRequestException && error.message === 'Add-ons must be one-time prices');
  });

  it('bills a one-time add-on on the first invoice: the charge total is the first payment plus the add-on', async () => {
    const { service, checkouts, recorded } = build({
      prices: {
        4: { productId: 7, amount: '30.00', recurring: recurring() },
        5: { productId: 8, amount: '5.00' },
      },
      products: [PRODUCT, product({ id: 8, key: 'extra', name: 'Extra', ownerId: 6 })],
    });

    await start(service, [5]);

    assert.equal(recorded[0].amount.toString(), '35.00');
    assert.deepEqual(checkouts[0].lineItems.map((l: any) => l.amountCents), [3000, 500]);
    assert.ok(checkouts[0].subscription);
  });

  it('sends no subscription for a one-time price', async () => {
    const { service, checkouts } = build();

    await start(service);

    assert.equal(checkouts[0].subscription, undefined);
  });
});
