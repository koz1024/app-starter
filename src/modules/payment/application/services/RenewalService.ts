import { Injectable, Logger } from '@nestjs/common';
import { ChargeService } from './ChargeService';
import { ChargeSettlementService } from './ChargeSettlementService';
import { SubscriptionService } from './SubscriptionService';
import { ProviderService } from './ProviderService';
import { StripeGateway } from '../gateways/StripeGateway';
import type { PaymentGateway } from '../gateways/PaymentGateway';
import { SubscriptionStore } from '../../infrastructure/stores/SubscriptionStore';
import { Money } from '../../domain/valueObjects/Money';
import { EventBus } from '../../../../shared/events/EventBus';
import { subscriptionRenewed } from '../events/SubscriptionEvents';
import { ProviderCredentials } from './ProviderCredentials';

/** A paid invoice, as the provider reports it. */
export interface PaidInvoice {
  id: string;
  billingReason: string | null;
  subscriptionReference: string | null;
  amountPaidCents: number;
  /** Null when the notice did not carry it (the renewal then has no payment to refund). */
  paymentIntent: string | null;
}

/** Records each paid renewal of a subscription as a `renewal` charge. */
@Injectable()
export class RenewalService {
  private readonly logger = new Logger(RenewalService.name);
  private readonly stripe: PaymentGateway = new StripeGateway();

  constructor(
    private readonly subscriptionStore: SubscriptionStore,
    private readonly subscriptionService: SubscriptionService,
    private readonly chargeService: ChargeService,
    private readonly settlement: ChargeSettlementService,
    private readonly providerService: ProviderService,
    private readonly eventBus: EventBus,
    private readonly credentials: ProviderCredentials,
  ) {}

  async recordInvoicePaid(invoice: PaidInvoice, payload: unknown): Promise<void> {
    // The first invoice is the Checkout's own charge.
    if (invoice.billingReason === 'subscription_create') return;
    if (!invoice.subscriptionReference) return;
    const subscription = await this.subscriptionStore.findByReference(invoice.subscriptionReference);
    if (!subscription) {
      this.logger.warn(`Invoice ${invoice.id} is for unknown subscription ${invoice.subscriptionReference}; ignored`);
      return;
    }
    if (await this.chargeService.findByProviderReference(invoice.id)) return;

    const first = await this.chargeService.findById(subscription.firstChargeId);
    const amount = Money.fromCents(invoice.amountPaidCents).toString();
    const charge = await this.chargeService.record({
      contextType: first.contextType,
      contextId: first.contextId,
      metadata: JSON.stringify(first.metadata.toJSON()),
      payerId: first.payerId,
      priceId: subscription.priceId,
      providerId: first.providerId,
      amount,
      currencyCode: first.currencyCode,
      ownerId: first.ownerId,
      kind: 'renewal',
      providerReference: invoice.id,
      subscriptionId: subscription.id,
    }, [{ priceId: subscription.priceId, productId: subscription.productId, amount, position: 0 }]);

    // No `payment.charge.created`: a renewal is not a checkout. Settling it records no purchase.
    const paymentIntent = invoice.paymentIntent ?? (await this.paymentIntentOf(first.providerId, invoice.id));
    const paid = await this.settlement.settle(charge.id, 'paid', invoice.id, payload, paymentIntent);
    if (invoice.amountPaidCents > 0) await this.subscriptionStore.setFirstPaidChargeIfUnset(subscription.id, charge.id);
    await this.eventBus.publish(subscriptionRenewed({
      ...(await this.subscriptionService.outcomeOf(subscription, first)),
      chargeId: paid.id,
      amount,
      currencyCode: first.currencyCode,
    }));
  }

  /** Newer Stripe API versions leave the payment off the invoice notice: ask for it. A failed lookup loses nothing, the renewal just has no payment to refund. */
  private async paymentIntentOf(providerId: number, invoiceId: string): Promise<string | null> {
    try {
      const provider = await this.providerService.findById(providerId);
      return await this.stripe.paymentIntentOfInvoice(this.credentials.configFor(provider), invoiceId);
    } catch (error) {
      this.logger.warn(`Could not look up the payment of invoice ${invoiceId}: ${(error as Error).message}`);
      return null;
    }
  }
}
