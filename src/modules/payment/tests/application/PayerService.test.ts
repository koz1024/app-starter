import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PayerService } from '../../application/services/PayerService';

function build(items: unknown[] = []) {
  const calls: Record<string, unknown[]> = { start: [], charge: [], list: [], cancel: [], resume: [] };
  const service = new PayerService(
    { findById: async (id: number) => ({ id, ownerId: 6 }) } as never,
    { start: async (input: unknown) => { calls.start.push(input); return { checkout: { kind: 'redirect', redirectUrl: 'https://pay/x', providerReference: 'cs_1' } }; } } as never,
    { charge: async (input: unknown) => { calls.charge.push(input); return { status: 'paid', chargeId: 3 }; } } as never,
    { listForPayer: async (...args: unknown[]) => { calls.list.push(args); return items; } } as never,
    {
      cancelAtPeriodEnd: async (...args: unknown[]) => { calls.cancel.push(args); return {}; },
      resume: async (...args: unknown[]) => { calls.resume.push(args); return {}; },
    } as never,
  );
  return { service, calls };
}

const item = (subscription: unknown) => ({ purchaseId: 1, ownerId: 6, productName: 'Pro', purchasedAt: new Date(), amount: '9.00', currencyCode: 'USD', billingLabel: null, subscription });

describe('PayerService', () => {
  it('starts a Checkout for the caller, sold by the price\'s owner, in a per-payer context', async () => {
    const { service, calls } = build();
    const checkout = await service.checkout(8, { priceId: 4, successUrl: 's', cancelUrl: 'c' });
    assert.equal(checkout.redirectUrl, 'https://pay/x');
    assert.deepEqual(calls.start[0], {
      context: { type: 'direct', id: 8, metadata: { priceId: 4 } },
      payerId: 8, ownerId: 6, priceId: 4, addOnPriceIds: [], successUrl: 's', cancelUrl: 'c',
    });
  });

  it('charges one click for the caller, sold by the price\'s owner', async () => {
    const { service, calls } = build();
    assert.deepEqual(await service.chargeOneClick(8, 4), { status: 'paid', chargeId: 3 });
    assert.deepEqual(calls.charge[0], { context: { type: 'direct', id: 8, metadata: { priceId: 4 } }, payerId: 8, ownerId: 6, priceId: 4 });
  });

  it('lists the caller\'s purchases across every seller', async () => {
    const { service, calls } = build([item(null)]);
    const [line] = await service.purchases(8);
    assert.deepEqual(calls.list[0], [8]);
    assert.equal(line.canCancel, false);
    assert.equal(line.canResume, false);
  });

  it('offers cancel for a live subscription, resume for one cancelled at period end, neither once it ended', async () => {
    const live = { id: 2, status: 'active', currentPeriodEnd: new Date(), cancelAtPeriodEnd: false, endedAt: null };
    const ending = { ...live, cancelAtPeriodEnd: true };
    const ended = { ...live, status: 'canceled', cancelAtPeriodEnd: true, endedAt: new Date() };
    const { service } = build([item(live), item(ending), item(ended)]);
    const [a, b, c] = await service.purchases(8);
    assert.deepEqual([a.canCancel, a.canResume], [true, false]);
    assert.deepEqual([b.canCancel, b.canResume], [false, true]);
    assert.deepEqual([c.canCancel, c.canResume], [false, false]);
  });

  it('cancels and resumes only as the caller', async () => {
    const { service, calls } = build();
    await service.cancel(8, 2);
    await service.resume(8, 2);
    assert.deepEqual(calls.cancel[0], [2, 8]);
    assert.deepEqual(calls.resume[0], [2, 8]);
  });
});
