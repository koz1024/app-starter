import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ChargeAdminService } from '../../application/services/ChargeAdminService';
import { ChargeService } from '../../application/services/ChargeService';
import type { ChargeStore } from '../../infrastructure/stores/ChargeStore';
import type { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import type { ChargeRefundStore } from '../../infrastructure/stores/ChargeRefundStore';
import type { PriceStore } from '../../infrastructure/stores/PriceStore';
import { makeCharge } from '../fixtures/Charge.generated';
import { makeChargeRefund as makeRefund } from '../fixtures/ChargeRefund.generated';
import { chargeItem, FakeChargeItemStore, FakeChargeRefundStore, FakeChargeStore, product } from '../fixtures/payment';

function build() {
  const charges = new FakeChargeStore();
  const items = new FakeChargeItemStore();
  const refunds = new FakeChargeRefundStore();
  const emailQueries: unknown[] = [];
  const payers = [
    { id: 8, email: 'ann@example.com' },
    { id: 9, email: 'bob@example.com' },
  ];
  const userQuery = {
    summaries: async (filter: { ids?: number[]; email?: string }) => {
      emailQueries.push(filter);
      return payers.filter((p) => (
        (!filter.ids || filter.ids.includes(p.id)) && (!filter.email || p.email.includes(filter.email))
      ));
    },
  };
  const service = new ChargeAdminService(
    new ChargeService(charges as unknown as ChargeStore, items as unknown as ChargeItemStore),
    { listByChargeId: async () => [] } as never,
    refunds as unknown as ChargeRefundStore,
    { findByIds: async (ids: number[]) => [product({ id: 7, name: 'Pro plan' }), product({ id: 9, name: 'Addon' })].filter((p) => ids.includes(p.id)) } as never,
    { findByIdsIncludingDeleted: async (ids: number[]) => ids.map((id) => ({ id, displayLabel: () => `$${id} USD (fixed)` })) } as unknown as PriceStore,
    userQuery as never,
  );
  return { service, charges, items, refunds, emailQueries };
}

describe('ChargeAdminService.list', () => {
  it('shows the newest charges first, 20 per page', async () => {
    const { service, charges } = build();
    for (let id = 1; id <= 25; id++) {
      charges.charges.push(makeCharge({ id, payerId: 8, createdAt: new Date(Date.UTC(2024, 0, id)) }));
    }
    const first = await service.list({});
    assert.equal(first.rows.length, 20);
    assert.equal(first.rows[0].id, 25);
    assert.equal(first.total, 25);
    assert.equal(first.totalPages, 2);
    const second = await service.list({ page: 2 });
    assert.deepEqual(second.rows.map((r) => r.id), [5, 4, 3, 2, 1]);
  });

  it('filters by status, and "refunded" means any refund state but none', async () => {
    const { service, charges } = build();
    charges.charges.push(
      makeCharge({ id: 1, status: 'paid', paidAt: new Date() }),
      makeCharge({ id: 2, status: 'pending' }),
      makeCharge({ id: 3, status: 'paid', paidAt: new Date(), refundState: 'partial' }),
      makeCharge({ id: 4, status: 'paid', paidAt: new Date(), refundState: 'full' }),
    );
    assert.deepEqual((await service.list({ status: 'pending' })).rows.map((r) => r.id), [2]);
    assert.deepEqual((await service.list({ status: 'paid' })).rows.map((r) => r.id).sort(), ['1', '3', '4'].map(Number));
    assert.deepEqual((await service.list({ status: 'refunded' })).rows.map((r) => r.id).sort(), [3, 4]);
  });

  it('filters by payer email through auth, and finds nothing for an unknown email', async () => {
    const { service, charges, emailQueries } = build();
    charges.charges.push(makeCharge({ id: 1, payerId: 8 }), makeCharge({ id: 2, payerId: 9 }));
    const found = await service.list({ email: ' bob@' });
    assert.deepEqual(found.rows.map((r) => r.id), [2]);
    assert.deepEqual(emailQueries[0], { email: 'bob@' });
    assert.equal((await service.list({ email: 'nobody@' })).rows.length, 0);
  });

  it('filters by a from/to date, the "to" day included', async () => {
    const { service, charges } = build();
    charges.charges.push(
      makeCharge({ id: 1, createdAt: new Date('2024-03-01T10:00:00Z') }),
      makeCharge({ id: 2, createdAt: new Date('2024-03-02T23:00:00Z') }),
      makeCharge({ id: 3, createdAt: new Date('2024-03-03T00:00:00Z') }),
    );
    const result = await service.list({ from: '2024-03-02', to: '2024-03-02' });
    assert.deepEqual(result.rows.map((r) => r.id), [2]);
  });

  it('rejects an unknown status and an invalid date with 400', async () => {
    const { service } = build();
    await assert.rejects(() => service.list({ status: 'weird' }), BadRequestException);
    await assert.rejects(() => service.list({ from: 'not-a-date' }), BadRequestException);
  });

  it('an owner sees only their own charges, an admin (no owner scope) sees all', async () => {
    const { service, charges } = build();
    charges.charges.push(makeCharge({ id: 1, ownerId: 6 }), makeCharge({ id: 2, ownerId: 7 }));
    assert.deepEqual((await service.list({}, 6)).rows.map((r) => r.id), [1]);
    assert.equal((await service.list({}, undefined)).rows.length, 2);
  });

  it('puts the email and the product names on each row', async () => {
    const { service, charges, items } = build();
    charges.charges.push(makeCharge({ id: 1, payerId: 8, amount: '30.00', currencyCode: 'USD' }));
    items.items.push(chargeItem({ id: 1, chargeId: 1, productId: 7, position: 0 }), chargeItem({ id: 2, chargeId: 1, productId: 9, position: 1 }));
    const [row] = (await service.list({})).rows;
    assert.equal(row.email, 'ann@example.com');
    assert.equal(row.products, 'Pro plan, Addon');
    assert.equal(row.amount, '30.00');
  });
});

describe('ChargeAdminService.detail', () => {
  it('is 404 for a charge of another owner', async () => {
    const { service, charges } = build();
    charges.charges.push(makeCharge({ id: 1, ownerId: 7 }));
    await assert.rejects(() => service.detail(1, 6), NotFoundException);
    assert.equal((await service.detail(1, undefined)).charge.id, 1);
  });

  it('offers a refund only for unrefunded, non-zero items of a paid charge', async () => {
    const { service, charges, items, refunds } = build();
    charges.charges.push(makeCharge({ id: 1, payerId: 8, status: 'paid', paidAt: new Date(), refundState: 'partial' }));
    items.items.push(
      chargeItem({ id: 1, chargeId: 1, productId: 7, amount: '20.00', position: 0 }),
      chargeItem({ id: 2, chargeId: 1, productId: 9, amount: '10.00', position: 1, refundedAt: new Date() }),
      chargeItem({ id: 3, chargeId: 1, productId: 9, amount: '0.00', position: 2 }),
    );
    refunds.refunds.push(makeRefund({ id: 1, chargeId: 1, chargeItemId: 2, amount: '10.00', status: 'succeeded' }));
    const detail = await service.detail(1);
    assert.equal(detail.email, 'ann@example.com');
    assert.deepEqual(detail.items.map((i) => i.canRefund), [true, false, false]);
    assert.equal(detail.items[0].productName, 'Pro plan');
    assert.equal(detail.canRefundAll, true);
    assert.equal(detail.refunds.length, 1);
  });

  it('offers no refund on a charge that is not paid', async () => {
    const { service, charges, items } = build();
    charges.charges.push(makeCharge({ id: 1, status: 'pending' }));
    items.items.push(chargeItem({ id: 1, chargeId: 1, productId: 7, amount: '20.00' }));
    const detail = await service.detail(1);
    assert.equal(detail.items[0].canRefund, false);
    assert.equal(detail.canRefundAll, false);
  });
});
