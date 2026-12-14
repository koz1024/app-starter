import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PurchaseService } from '../../application/services/PurchaseService';
import type { PurchaseStore } from '../../infrastructure/stores/PurchaseStore';
import type { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import { chargeItem, FakeChargeItemStore, FakePurchaseStore } from '../fixtures/payment';
import { makeCharge } from '../fixtures/Charge.generated';

describe('PurchaseService.recordForCharge', () => {
  let purchases: FakePurchaseStore;
  let items: FakeChargeItemStore;
  let service: PurchaseService;
  const charge = makeCharge({ id: 3, payerId: 8, ownerId: 6, priceId: 4, status: 'paid' });

  beforeEach(() => {
    purchases = new FakePurchaseStore();
    items = new FakeChargeItemStore();
    service = new PurchaseService(purchases as unknown as PurchaseStore, items as unknown as ChargeItemStore);
    items.items.push(chargeItem({ id: 1, chargeId: 3, priceId: 4, productId: 7, position: 0 }));
  });

  it('records one purchase per item, for the charge\'s payer and owner', async () => {
    const recorded = await service.recordForCharge(charge);

    assert.equal(recorded.length, 1);
    assert.deepEqual(
      [recorded[0].payerId, recorded[0].productId, recorded[0].chargeId, recorded[0].priceId, recorded[0].ownerId],
      [8, 7, 3, 4, 6],
    );
    assert.equal(recorded[0].purchaseKey, '3:7');
  });

  it('is idempotent: recording the same charge again adds nothing and returns the same purchases', async () => {
    const first = await service.recordForCharge(charge);
    const again = await service.recordForCharge(charge);

    assert.equal(purchases.purchases.length, 1);
    assert.deepEqual(again.map((p) => p.id), first.map((p) => p.id));
  });

  it('records each item of a charge with several, one purchase each', async () => {
    items.items.push(chargeItem({ id: 2, chargeId: 3, priceId: 5, productId: 9, position: 1 }));

    const recorded = await service.recordForCharge(charge);

    assert.deepEqual(recorded.map((p) => p.productId).sort(), [7, 9]);
  });

  it('does not count another charge\'s purchase of the same product as this one\'s', async () => {
    items.items.push(chargeItem({ id: 2, chargeId: 4, priceId: 4, productId: 7 }));
    await service.recordForCharge(makeCharge({ id: 4, payerId: 8, ownerId: 6 }));

    const recorded = await service.recordForCharge(charge);

    assert.equal(purchases.purchases.length, 2);
    assert.deepEqual(recorded.map((p) => p.chargeId), [3]);
  });

  it('records nothing for a charge without items', async () => {
    assert.deepEqual(await service.recordForCharge(makeCharge({ id: 99 })), []);
    assert.equal(purchases.purchases.length, 0);
  });
});
