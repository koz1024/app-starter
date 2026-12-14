import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CHARGES_PAGE_SIZE, ChargeQuery } from '../../application/queries/ChargeQuery';
import { makeCharge } from '../fixtures/Charge.generated';
import { makePrice } from '../fixtures/Price.generated';

function build(data: { charges?: ReturnType<typeof makeCharge>[]; prices?: ReturnType<typeof makePrice>[]; total?: number } = {}) {
  const calls = { activity: [] as any[], exists: [] as any[], page: [] as any[], prices: [] as any[] };
  const chargeStore = {
    activityByPayer: async (...a: any[]) => { calls.activity.push(a); return [{ payerId: 1, lastChargeAt: null, paid: 2 }]; },
    existsForPayer: async (...a: any[]) => { calls.exists.push(a); return true; },
    findByPayerPaginated: async (...a: any[]) => {
      calls.page.push(a);
      return { rows: data.charges ?? [], total: data.total ?? (data.charges ?? []).length };
    },
  };
  const priceStore = {
    findByIdsIncludingDeleted: async (ids: number[]) => { calls.prices.push(ids); return (data.prices ?? []).filter((p) => ids.includes(p.id)); },
  };
  return { query: new ChargeQuery(chargeStore as never, priceStore as never, {} as never), calls };
}

describe('ChargeQuery for the payer screens', () => {
  it('activity is scoped to the viewer’s charges', async () => {
    const { query, calls } = build();
    assert.deepEqual(await query.activity(7), [{ payerId: 1, lastChargeAt: null, paid: 2 }]);
    await query.activity(undefined);
    assert.deepEqual(calls.activity, [[7], [undefined]]);
  });

  it('hasPayer asks for a charge of the viewer’s', async () => {
    const { query, calls } = build();
    assert.equal(await query.hasPayer(5, 7), true);
    assert.deepEqual(calls.exists, [[5, 7]]);
  });

  it('lists a payer’s charges 10 per page, scoped to the viewer', async () => {
    const { query, calls } = build();
    await query.listForPayer(5, 7, 3);
    assert.equal(CHARGES_PAGE_SIZE, 10);
    assert.deepEqual(calls.page, [[5, 20, 10, 7]]);
  });

  it('shows price label, amount, currency, status, paid at and provider reference', async () => {
    const paidAt = new Date('2026-10-02T10:00:00Z');
    const { query } = build({
      charges: [makeCharge({
        id: 4, priceId: 8, amount: '19.99', currencyCode: 'EUR', status: 'paid', paidAt, providerReference: 'pi_123',
        createdAt: new Date('2026-10-01T10:00:00Z'),
      })],
      prices: [makePrice({ id: 8 })],
    });
    const { items, total } = await query.listForPayer(5, 7, 1);
    assert.equal(total, 1);
    assert.equal(items[0].id, 4);
    assert.equal(items[0].amount, '19.99');
    assert.equal(items[0].currencyCode, 'EUR');
    assert.equal(items[0].status, 'paid');
    assert.equal(items[0].paidAt, paidAt);
    assert.equal(items[0].providerReference, 'pi_123');
    assert.match(items[0].priceLabel, /\(.+\)$/);
  });

  it('falls back to "Price #id" when the price is gone', async () => {
    const { query } = build({ charges: [makeCharge({ id: 4, priceId: 99 })], prices: [] });
    assert.equal((await query.listForPayer(5, 7, 1)).items[0].priceLabel, 'Price #99');
  });
});
