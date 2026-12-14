import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ChargeService } from './ChargeService';
import { ChargeEventService } from './ChargeEventService';
import { ChargeSettlementService } from './ChargeSettlementService';
import { ProviderService } from './ProviderService';
import { PriceService } from './PriceService';
import { ProductService } from './ProductService';
import type { ChargeContext } from './CheckoutService';
import { ProductProviderRefService } from './ProductProviderRefService';
import { SubscriptionService } from './SubscriptionService';
import type { Charge } from '../../domain/models/Charge';
import type { PaymentCustomer } from '../../domain/models/PaymentCustomer';
import type { Price } from '../../domain/models/Price';
import type { Product } from '../../domain/models/Product';
import type { Provider } from '../../domain/models/Provider';
import { PurchaseQuery } from '../queries/PurchaseQuery';
import { PaymentCustomerStore } from '../../infrastructure/stores/PaymentCustomerStore';
import { Money } from '../../domain/valueObjects/Money';
import { StripeGateway } from '../gateways/StripeGateway';
import type { PaymentGateway } from '../gateways/PaymentGateway';
import { EventBus } from '../../../../shared/events/EventBus';
import { chargeCreated, chargeOutcome } from '../events/ChargeEvents';
import { ProviderCredentials } from './ProviderCredentials';

export interface OneClickChargeInput {
  context: ChargeContext;
  payerId: number;
  ownerId: number;
  priceId: number;
  /** When the payer's countdown for the price began (null: now). */
  countdownStartedAt?: Date | null;
}

export type OneClickResult =
  | { status: 'paid'; chargeId: number }
  | { status: 'needs_checkout'; reason: 'no_saved_card' | 'declined' | 'authentication_required' | 'error' };

/** Charges the card a payer saved on an earlier Checkout, with no form. */
@Injectable()
export class OneClickChargeService {
  private readonly logger = new Logger(OneClickChargeService.name);
  private readonly stripe = new StripeGateway();

  constructor(
    private readonly chargeService: ChargeService,
    private readonly chargeEventService: ChargeEventService,
    private readonly settlement: ChargeSettlementService,
    private readonly providerService: ProviderService,
    private readonly priceService: PriceService,
    private readonly productService: ProductService,
    private readonly purchaseQuery: PurchaseQuery,
    private readonly paymentCustomerStore: PaymentCustomerStore,
    private readonly productProviderRefService: ProductProviderRefService,
    private readonly subscriptionService: SubscriptionService,
    private readonly eventBus: EventBus,
    private readonly credentials: ProviderCredentials,
  ) {}

  async charge(input: OneClickChargeInput): Promise<OneClickResult> {
    const price = await this.priceService.findById(input.priceId);
    const product = await this.productService.findById(price.productId);
    const owned = await this.purchaseQuery.ownedProductIds(input.payerId, input.ownerId);
    if (owned.has(product.id)) throw new ConflictException('You already own this product');

    const customer = await this.paymentCustomerStore.findByKey(price.providerId, input.payerId);
    if (!customer || customer.paymentMethodReference === null) {
      return { status: 'needs_checkout', reason: 'no_saved_card' };
    }

    const now = new Date();
    const recurring = price.isRecurring();
    // A subscription's first payment is `0.00` with a trial, the discounted amount otherwise.
    const amount = (recurring
      ? price.firstPaymentAmount(now, input.countdownStartedAt ?? null)
      : price.effectiveAmount(now, input.countdownStartedAt ?? null)).toString();
    const charge = await this.chargeService.record({
      contextType: input.context.type,
      contextId: input.context.id,
      metadata: JSON.stringify(input.context.metadata ?? {}),
      payerId: input.payerId,
      priceId: price.id,
      providerId: price.providerId,
      amount,
      currencyCode: price.currencyCode,
      ownerId: input.ownerId,
      kind: 'off_session',
    }, [{ priceId: price.id, productId: product.id, amount, position: 0 }]);
    await this.chargeEventService.append(charge.id, 'created', {
      amount,
      items: [{ priceId: price.id, productId: product.id, amount }],
      kind: 'off_session',
    });
    await this.eventBus.publish(chargeCreated(chargeOutcome(charge, await this.chargeService.itemsOf(charge.id))));

    const provider = await this.providerService.findById(price.providerId);
    if (recurring) return this.startSubscription(input, price, product, provider, customer, charge, amount);
    let result;
    try {
      result = await this.gatewayFor(provider.type.toString()).chargeOffSession(this.credentials.configFor(provider), {
        customerReference: customer.customerReference,
        paymentMethodReference: customer.paymentMethodReference,
        amountCents: Money.create(amount).toCents(),
        currencyCode: price.currencyCode,
        chargeId: charge.id,
        description: product.name,
      });
    } catch (error) {
      // Not a card refusal (the network, the provider): did Stripe charge? `payment_intent.succeeded` settles it later if so.
      this.logger.error(`One-click charge #${charge.id} failed: ${(error as Error).message}`);
      return { status: 'needs_checkout', reason: 'error' };
    }

    if (result.status === 'succeeded') {
      await this.settlement.settle(charge.id, 'paid', result.reference, { oneClick: true, reference: result.reference }, result.reference);
      return { status: 'paid', chargeId: charge.id };
    }
    await this.settlement.settle(charge.id, 'failed', result.reference, { oneClick: true, code: result.code });
    return {
      status: 'needs_checkout',
      reason: result.code === 'authentication_required' ? 'authentication_required' : 'declined',
    };
  }

  /** The recurring branch: creates the subscription on the saved card; the charge is its first payment. */
  private async startSubscription(
    input: OneClickChargeInput, price: Price, product: Product, provider: Provider,
    customer: PaymentCustomer, charge: Charge, firstPayment: string,
  ): Promise<OneClickResult> {
    const gateway = this.gatewayFor(provider.type.toString());
    const config = this.credentials.configFor(provider);
    const regularAmountCents = price.regularPrice.toCents();
    const discountCents = price.trialDays === null ? Math.max(0, regularAmountCents - Money.create(firstPayment).toCents()) : 0;
    let result;
    try {
      const productReference = await this.productProviderRefService.ensure(product, provider);
      const couponReference = discountCents > 0
        ? await gateway.createFirstPaymentCoupon(config, { amountCents: discountCents, currencyCode: price.currencyCode })
        : null;
      result = await gateway.createSubscriptionOffSession(config, {
        customerReference: customer.customerReference,
        paymentMethodReference: customer.paymentMethodReference!,
        productReference,
        unitAmountCents: regularAmountCents,
        currencyCode: price.currencyCode,
        interval: price.billingInterval!,
        intervalCount: price.billingIntervalCount!,
        trialDays: price.trialDays,
        couponReference,
        chargeId: charge.id,
      });
    } catch (error) {
      // Not a card refusal: Stripe may have created the subscription; `customer.subscription.created` recovers it.
      this.logger.error(`One-click subscription for charge #${charge.id} failed: ${(error as Error).message}`);
      return { status: 'needs_checkout', reason: 'error' };
    }

    if (result.status === 'created') {
      const settled = await this.settlement.settle(
        charge.id, 'paid', result.latestPaymentIntent ?? result.subscriptionReference,
        { oneClick: true, subscription: result.subscriptionReference }, result.latestPaymentIntent,
      );
      try {
        await this.subscriptionService.start(settled, result.subscriptionReference);
      } catch (error) {
        // The charge is paid; `customer.subscription.created` is refused until `start` works, and starts it then.
        this.logger.error(`Subscription ${result.subscriptionReference} of charge #${charge.id} not recorded yet: ${(error as Error).message}`);
      }
      return { status: 'paid', chargeId: charge.id };
    }
    await this.settlement.settle(charge.id, 'failed', null, { oneClick: true, code: result.code });
    return {
      status: 'needs_checkout',
      reason: result.code === 'authentication_required' ? 'authentication_required' : 'declined',
    };
  }

  private gatewayFor(type: string): PaymentGateway {
    if (type === 'Stripe') return this.stripe;
    throw new BadRequestException(`Unsupported provider type: ${type}`);
  }
}
