import { BadGatewayException, BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { ChargeService } from './ChargeService';
import { ChargeEventService } from './ChargeEventService';
import { ProviderService } from './ProviderService';
import { PurchaseService } from './PurchaseService';
import { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import { ChargeRefundStore } from '../../infrastructure/stores/ChargeRefundStore';
import { StripeGateway } from '../gateways/StripeGateway';
import type { PaymentGateway } from '../gateways/PaymentGateway';
import { Charge } from '../../domain/models/Charge';
import type { ChargeItem } from '../../domain/models/ChargeItem';
import { Money } from '../../domain/valueObjects/Money';
import { EventBus } from '../../../../shared/events/EventBus';
import { chargeOutcome, chargeRefunded } from '../events/ChargeEvents';
import { ProviderCredentials } from './ProviderCredentials';

/** Refunds from the panel, and the refunds Stripe reports (a dashboard refund, a replay). */
@Injectable()
export class RefundService {
  private readonly logger = new Logger(RefundService.name);
  private readonly stripe: PaymentGateway = new StripeGateway();

  constructor(
    private readonly chargeService: ChargeService,
    private readonly chargeEventService: ChargeEventService,
    private readonly providerService: ProviderService,
    private readonly purchaseService: PurchaseService,
    private readonly chargeItemStore: ChargeItemStore,
    private readonly chargeRefundStore: ChargeRefundStore,
    private readonly eventBus: EventBus,
    private readonly credentials: ProviderCredentials,
  ) {}

  /** The PaymentIntent a charge was paid with: the stored one, a `pi_` reference, or the one behind its Checkout Session. */
  async paymentIntentFor(charge: Charge): Promise<string> {
    if (charge.paymentReference) return charge.paymentReference;
    const reference = charge.providerReference;
    if (reference?.startsWith('pi_')) return reference;
    if (reference?.startsWith('cs_')) {
      const provider = await this.providerService.findById(charge.providerId);
      let intent: string | null;
      try {
        intent = await this.stripe.paymentIntentOfCheckout(this.credentials.configFor(provider), reference);
      } catch (error) {
        throw new BadGatewayException(`Stripe refused the refund: ${(error as Error).message}`);
      }
      if (intent) {
        await this.chargeService.setPaymentReference(charge.id, intent);
        return intent;
      }
    }
    throw new ConflictException('This charge has no payment to refund');
  }

  /** Refunds the given items (or every refundable one) in full, with one Stripe refund. */
  async refundItems(chargeId: number, itemIds: number[] | 'all', ownerId?: number): Promise<Charge> {
    const charge = await this.chargeService.findById(chargeId, ownerId);
    if (!charge.status.isPaid()) throw new ConflictException('Only a paid charge can be refunded');

    const items = await this.chargeService.itemsOf(charge.id);
    const chosen = this.resolveItems(items, itemIds);
    const totalCents = chosen.reduce((sum, item) => sum + item.amount.toCents(), 0);
    const recordedCents = await this.chargeRefundStore.sumRecordedCents(charge.id);
    if (totalCents > charge.amount.toCents() - recordedCents) {
      throw new ConflictException('The refund exceeds what is left on this charge');
    }
    const paymentIntentReference = await this.paymentIntentFor(charge);

    const rows = await this.chargeRefundStore.createWithinLimit(charge.id, charge.amount.toCents(), chosen.map((item) => ({
      chargeId: charge.id,
      chargeItemId: item.id,
      amount: item.amount.toString(),
      source: 'panel' as const,
      status: 'pending' as const,
      providerReference: null,
      ownerId: charge.ownerId,
    })));
    if (rows === 'duplicate') throw new ConflictException('This item is already refunded');
    if (!rows) throw new ConflictException('The refund exceeds what is left on this charge');
    const rowIds = rows.map((r) => r.id);

    const provider = await this.providerService.findById(charge.providerId);
    let reference: string;
    try {
      const sortedIds = chosen.map((i) => i.id).sort((a, b) => a - b);
      ({ reference } = await this.stripe.refund(this.credentials.configFor(provider), {
        paymentIntentReference,
        amountCents: totalCents,
        idempotencyKey: `refund-${charge.id}-${sortedIds.join('-')}`,
      }));
    } catch (error) {
      await this.chargeRefundStore.setStatus(rowIds, 'failed');
      throw new BadGatewayException(`Stripe refused the refund: ${(error as Error).message}`);
    }

    await this.chargeRefundStore.setStatus(rowIds, 'succeeded', reference);
    const itemIdList = chosen.map((i) => i.id);
    const refundedTotal = recordedCents + totalCents;
    const everyItemRefunded = items.every((i) => i.refundedAt !== null || itemIdList.includes(i.id));
    const full = everyItemRefunded || refundedTotal === charge.amount.toCents();
    // A refund that makes the charge whole also finishes the zero-amount items and their purchases.
    const leftovers = full ? items.filter((i) => i.refundedAt === null && !itemIdList.includes(i.id)) : [];
    await this.chargeItemStore.markRefunded(charge.id, [...itemIdList, ...leftovers.map((i) => i.id)]);
    await this.purchaseService.revoke(charge.id, [...chosen, ...leftovers].map((i) => i.productId));
    const saved = await this.chargeService.setRefundState(charge.id, full ? 'full' : 'partial');
    await this.chargeEventService.append(charge.id, 'refunded', {
      amount: Money.fromCents(totalCents).toString(),
      itemIds: itemIdList,
      source: 'panel',
    });
    await this.eventBus.publish(chargeRefunded({
      ...chargeOutcome(saved, items),
      refundId: rowIds[0],
      refundAmount: Money.fromCents(totalCents).toString(),
      refundedTotal: Money.fromCents(refundedTotal).toString(),
      full,
      refundedItems: chosen.map((i) => ({ priceId: i.priceId, productId: i.productId, amount: i.amount.toString() })),
      source: 'panel',
    }));
    return saved;
  }

  /**
   * Records what Stripe says is refunded on a payment. The amount is cumulative, so a replay, or a
   * refund the panel already recorded, adds nothing; a full refund revokes every purchase.
   */
  async recordFromStripe(paymentIntentReference: string, amountRefundedCents: number, payload: unknown): Promise<void> {
    const charge = await this.chargeService.findByPaymentReference(paymentIntentReference);
    if (!charge) {
      this.logger.warn(`charge.refunded for ${paymentIntentReference}: no charge has this payment`);
      return;
    }
    await this.chargeEventService.append(charge.id, 'webhook_received', payload);
    const recorded = await this.chargeRefundStore.recordCumulative(charge.id, amountRefundedCents, {
      chargeItemId: null,
      source: 'stripe',
      status: 'succeeded',
      providerReference: null,
      ownerId: charge.ownerId,
    });
    if (!recorded) return;
    const { refund, diffCents: diff } = recorded;
    const items = await this.chargeService.itemsOf(charge.id);
    const full = amountRefundedCents >= charge.amount.toCents();
    let refundedItems: ChargeItem[] = [];
    let saved = charge;
    if (full) {
      refundedItems = items.filter((i) => i.refundedAt === null);
      await this.chargeItemStore.markRefunded(charge.id, refundedItems.map((i) => i.id));
      await this.purchaseService.revoke(charge.id, items.map((i) => i.productId));
      saved = await this.chargeService.setRefundState(charge.id, 'full');
    } else {
      saved = await this.chargeService.setRefundState(charge.id, 'partial');
    }
    await this.chargeEventService.append(charge.id, 'refunded', {
      amount: Money.fromCents(diff).toString(),
      refundedTotal: Money.fromCents(amountRefundedCents).toString(),
      itemIds: refundedItems.map((i) => i.id),
      source: 'stripe',
    });
    await this.eventBus.publish(chargeRefunded({
      ...chargeOutcome(saved, items),
      refundId: refund.id,
      refundAmount: Money.fromCents(diff).toString(),
      refundedTotal: Money.fromCents(amountRefundedCents).toString(),
      full,
      refundedItems: refundedItems.map((i) => ({ priceId: i.priceId, productId: i.productId, amount: i.amount.toString() })),
      source: 'stripe',
    }));
  }

  private resolveItems(items: ChargeItem[], itemIds: number[] | 'all'): ChargeItem[] {
    if (itemIds === 'all') {
      const remaining = items.filter((i) => i.refundedAt === null && i.amount.toCents() > 0);
      if (remaining.length === 0) throw new ConflictException('Nothing left to refund');
      return remaining;
    }
    const chosen: ChargeItem[] = [];
    for (const id of [...new Set(itemIds)]) {
      const item = items.find((i) => i.id === id);
      if (!item) throw new BadRequestException(`Item #${id} is not part of this charge`);
      if (item.refundedAt !== null) throw new ConflictException('This item is already refunded');
      chosen.push(item);
    }
    if (chosen.every((i) => i.amount.toCents() === 0)) throw new ConflictException('Nothing left to refund');
    return chosen.filter((i) => i.amount.toCents() > 0);
  }
}
