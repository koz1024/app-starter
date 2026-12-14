import { Injectable } from '@nestjs/common';
import { PurchaseStore } from '../../infrastructure/stores/PurchaseStore';
import { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import { Charge } from '../../domain/models/Charge';
import { Purchase } from '../../domain/models/Purchase';

@Injectable()
export class PurchaseService {
  constructor(
    private readonly purchaseStore: PurchaseStore,
    private readonly chargeItemStore: ChargeItemStore,
  ) {}

  /**
   * Records a purchase of the product of each item of a paid charge. Safe to call
   * again for the same charge (a webhook replay, or a retry after a crash): the
   * unique `purchaseKey` makes the repeat a no-op.
   */
  async recordForCharge(charge: Charge): Promise<Purchase[]> {
    // A renewal pays for a product the payer already holds through its subscription.
    if (charge.kind === 'renewal') return [];
    const items = await this.chargeItemStore.findByChargeId(charge.id);
    for (const item of items) {
      await this.purchaseStore.insertIgnore({
        payerId: charge.payerId,
        productId: item.productId,
        chargeId: charge.id,
        priceId: item.priceId,
        purchaseKey: Purchase.keyFor(charge.id, item.productId),
        ownerId: charge.ownerId,
      });
    }
    return this.purchaseStore.findByChargeId(charge.id);
  }

  /** Ties the charge's purchase of the product to the subscription the charge started. */
  async linkSubscription(chargeId: number, productId: number, subscriptionId: number): Promise<void> {
    await this.purchaseStore.linkSubscription(chargeId, productId, subscriptionId);
  }

  /** Revokes the charge's purchases of these products (a refund); `purchases.<key>` reads false again unless another purchase of the product stands. */
  async revoke(chargeId: number, productIds: number[]): Promise<void> {
    // A refund never ends a subscription: the purchase a subscription started follows its status instead.
    const subscribed = new Set((await this.purchaseStore.findByChargeId(chargeId))
      .filter((p) => p.subscriptionId !== null).map((p) => p.productId));
    await this.purchaseStore.revoke(chargeId, productIds.filter((id) => !subscribed.has(id)));
  }
}
