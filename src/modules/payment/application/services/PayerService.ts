import { Injectable } from '@nestjs/common';
import { PurchaseQuery, type PurchaseListItem } from '../queries/PurchaseQuery';
import { SubscriptionSelfService } from './SubscriptionSelfService';
import { CheckoutService, type ChargeContext } from './CheckoutService';
import { OneClickChargeService, type OneClickResult } from './OneClickChargeService';
import { PriceService } from './PriceService';
import type { CheckoutSession } from '../gateways/PaymentGateway';
import type { Subscription } from '../../domain/models/Subscription';

/** A purchase line with what the payer may do to its subscription. */
export type PayerPurchaseItem = PurchaseListItem & { canCancel: boolean; canResume: boolean };

const CANCELABLE = new Set(['trialing', 'active', 'past_due']);

/**
 * What a logged-in user does as a payer: buy a price (Checkout or one click), see their purchases,
 * and cancel or resume their own subscriptions. The payer is always the caller (`user.sub`); the
 * seller is the price's owner.
 */
@Injectable()
export class PayerService {
  constructor(
    private readonly priceService: PriceService,
    private readonly checkoutService: CheckoutService,
    private readonly oneClick: OneClickChargeService,
    private readonly purchaseQuery: PurchaseQuery,
    private readonly subscriptionSelfService: SubscriptionSelfService,
  ) {}

  /** The charge context of a direct purchase: one per payer, so a pending Checkout for the same items is reused. */
  static context(payerId: number, priceId: number): ChargeContext {
    return { type: 'direct', id: payerId, metadata: { priceId } };
  }

  async checkout(payerId: number, input: { priceId: number; addOnPriceIds?: number[]; successUrl: string; cancelUrl: string }): Promise<CheckoutSession> {
    const price = await this.priceService.findById(input.priceId);
    const { checkout } = await this.checkoutService.start({
      context: PayerService.context(payerId, price.id),
      payerId,
      ownerId: price.ownerId,
      priceId: price.id,
      addOnPriceIds: input.addOnPriceIds ?? [],
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
    });
    return checkout;
  }

  async chargeOneClick(payerId: number, priceId: number): Promise<OneClickResult> {
    const price = await this.priceService.findById(priceId);
    return this.oneClick.charge({ context: PayerService.context(payerId, price.id), payerId, ownerId: price.ownerId, priceId: price.id });
  }

  async purchases(payerId: number): Promise<PayerPurchaseItem[]> {
    const items = await this.purchaseQuery.listForPayer(payerId);
    return items.map((item) => {
      const sub = item.subscription;
      const ended = sub !== null && (sub.endedAt !== null || sub.status === 'canceled');
      return {
        ...item,
        canCancel: sub !== null && CANCELABLE.has(sub.status) && !sub.cancelAtPeriodEnd && sub.endedAt === null,
        canResume: sub !== null && sub.cancelAtPeriodEnd && !ended,
      };
    });
  }

  cancel(payerId: number, subscriptionId: number): Promise<Subscription> {
    return this.subscriptionSelfService.cancelAtPeriodEnd(subscriptionId, payerId);
  }

  resume(payerId: number, subscriptionId: number): Promise<Subscription> {
    return this.subscriptionSelfService.resume(subscriptionId, payerId);
  }
}
