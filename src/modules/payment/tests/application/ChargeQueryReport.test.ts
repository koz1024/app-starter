import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ChargeQuery } from '../../application/queries/ChargeQuery';
import { makeCharge } from '../fixtures/Charge.generated';

const window = { from: new Date('2026-10-01T00:00:00Z'), to: new Date('2026-10-08T00:00:00Z') };

function build(data: {
  paid?: ReturnType<typeof makeCharge>[];
  groups?: { status: string; everFailed: boolean; count: number }[];
  filtered?: { charge: ReturnType<typeof makeCharge>; everFailed: boolean }[];
  total?: number;
} = {}) {
  const calls = { paid: [] as any[], counts: [] as any[], filtered: [] as any[] };
  const chargeStore = {
    findPaidBetween: async (...a: any[]) => { calls.paid.push(a); return data.paid ?? []; },
    countByStatusCreatedBetween: async (...a: any[]) => { calls.counts.push(a); return data.groups ?? []; },
    findEffectiveFiltered: async (...a: any[]) => {
      calls.filtered.push(a);
      return { rows: data.filtered ?? [], total: data.total ?? (data.filtered ?? []).length };
    },
  };
  return { query: new ChargeQuery(chargeStore as never, {} as never, {} as never), calls };
}

describe('ChargeQuery for the payments report', () => {
  it('folds (status, ever failed) groups into four effective counts that sum to started', async () => {
    const { query, calls } = build({
      groups: [
        { status: 'pending', everFailed: false, count: 2 },
        { status: 'pending', everFailed: true, count: 1 },
        { status: 'canceled', everFailed: true, count: 3 },
        { status: 'canceled', everFailed: false, count: 4 },
        { status: 'failed', everFailed: true, count: 5 },
        { status: 'paid', everFailed: true, count: 6 },
        { status: 'paid', everFailed: false, count: 7 },
      ],
    });
    const counts = await query.effectiveStatusCountsCreatedIn(window, 7);
    assert.deepEqual(counts, { pending: 2, paid: 13, failed: 9, canceled: 4 });
    assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), 28);
    assert.deepEqual(calls.counts, [[window.from, window.to, 7]]);
  });

  it('reports all four keys when nothing was started', async () => {
    const { query } = build();
    assert.deepEqual(await query.effectiveStatusCountsCreatedIn(window), { pending: 0, paid: 0, failed: 0, canceled: 0 });
  });

  it('paidIn maps rows as paid and passes the owner scope', async () => {
    const paidAt = new Date('2026-10-02T10:00:00Z');
    const { query, calls } = build({
      paid: [makeCharge({ id: 4, contextId: 9, metadata: '{"orderId":3}', payerId: 5, amount: '19.99', currencyCode: 'EUR', status: 'paid', paidAt })],
    });
    const rows = await query.paidIn(window, undefined);
    assert.deepEqual(calls.paid, [[window.from, window.to, undefined]]);
    assert.equal(rows[0].effectiveStatus, 'paid');
    assert.equal(rows[0].amount, '19.99');
    assert.equal(rows[0].currencyCode, 'EUR');
    assert.deepEqual(rows[0].metadata, { orderId: 3 });
    assert.equal(rows[0].contextId, 9);
    assert.equal(rows[0].paidAt, paidAt);
  });

  it('lists rows with the effective status: a canceled charge that failed shows Failed', async () => {
    const { query } = build({
      filtered: [
        { charge: makeCharge({ id: 2, status: 'canceled' }), everFailed: true },
        { charge: makeCharge({ id: 1, status: 'canceled' }), everFailed: false },
      ],
      total: 40,
    });
    const { rows, total } = await query.listCreatedIn(window, undefined, 0, 20, 7);
    assert.deepEqual(rows.map((r) => r.effectiveStatus), ['failed', 'canceled']);
    assert.equal(total, 40);
  });

  it('filters by the stored combinations of the effective status, and by none without a filter', async () => {
    const { query, calls } = build();
    await query.listCreatedIn(window, 'failed', 20, 20, 7);
    await query.listCreatedIn(window, undefined, 0, 20, undefined);
    assert.deepEqual(calls.filtered[0][0].statusCriteria, [
      { status: 'failed', everFailed: null },
      { status: 'pending', everFailed: true },
      { status: 'canceled', everFailed: true },
    ]);
    assert.deepEqual(calls.filtered[0].slice(1), [20, 20, 7]);
    assert.equal(calls.filtered[1][0].statusCriteria, undefined);
    assert.equal(calls.filtered[1][3], undefined);
  });
});
