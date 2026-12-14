import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ChargeService } from './ChargeService';
import { ChargeEventService } from './ChargeEventService';
import { ProviderService } from './ProviderService';
import { PriceService } from './PriceService';
import { ProductService } from './ProductService';
import { PurchaseQuery } from '../queries/PurchaseQuery';
import { PaymentCustomerService } from './PaymentCustomerService';
import { Charge } from '../../domain/models/Charge';
import { Price } from '../../domain/models/Price';
import type { Product } from '../../domain/models/Product';
import { Money } from '../../domain/valueObjects/Money';
import type { RecordChargeItemInput } from './ChargeService';
import { StripeGateway } from '../gateways/StripeGateway';
import { EventBus } from '../../../../shared/events/EventBus';
import { chargeCreated, chargeOutcome } from '../events/ChargeEvents';
import type { CheckoutSession, PaymentGateway, SubscriptionCheckout } from '../gateways/PaymentGateway';
import { ProviderCredentials } from './ProviderCredentials';

/**
 * What a checkout is for. The asking module names it (`type`, e.g. `order`)
 * and identifies it (`id`); payment stores both without interpreting them.
 * `metadata` is carried on the charge for the asking module's own use.
 */
export interface ChargeContext {
  type: string;
  id: number;
  metadata?: Record<string, unknown>;
}

export interface StartCheckoutInput {
  context: ChargeContext;
  payerId: number;
  ownerId: number;
  priceId: number;
  /** Further prices bought in the same payment, in order after `priceId`; all share its provider and currency. */
  addOnPriceIds?: number[];
  /** When the customer's countdown for the main price began, instead of looking for a pending charge that holds it. */
  countdownStartedAt?: Date | null;
  successUrl: string;
  cancelUrl: string;
}

@Injectable()
export class CheckoutService {
  private readonly stripe = new StripeGateway();

  constructor(
    private readonly chargeService: ChargeService,
    private readonly chargeEventService: ChargeEventService,
    private readonly providerService: ProviderService,
    private readonly priceService: PriceService,
    private readonly productService: ProductService,
    private readonly purchaseQuery: PurchaseQuery,
    private readonly eventBus: EventBus,
    private readonly paymentCustomerService: PaymentCustomerService,
    private readonly credentials: ProviderCredentials,
  ) {}

  async start(input: StartCheckoutInput): Promise<{ charge: Charge; checkout: CheckoutSession }> {
    const prices: Price[] = [await this.priceService.findById(input.priceId)];
    for (const priceId of input.addOnPriceIds ?? []) prices.push(await this.priceService.findById(priceId));
    const main = prices[0];
    if (prices.some((p) => p.providerId !== main.providerId || p.currencyCode !== main.currencyCode)) {
      throw new BadRequestException('All items of a checkout must use the same provider and currency');
    }
    const products: Product[] = [];
    for (const price of prices) products.push(await this.productService.findById(price.productId));
    if (prices.slice(1).some((p) => p.isRecurring())) throw new BadRequestException('Add-ons must be one-time prices');
    if (main.trialDays !== null && prices.length > 1) {
      throw new BadRequestException("A free-trial subscription can't include add-ons");
    }
    const owned = await this.purchaseQuery.ownedProductIds(input.payerId, input.ownerId);
    if (products.some((product) => owned.has(product.id))) throw new ConflictException('You already own this product');

    // Each price keeps its own countdown: it began with the oldest pending charge of this context that holds it.
    const now = new Date();
    const pending = await this.chargeService.findPendingByContext(input.context.type, input.context.id);
    const pendingItems = pending.length > 0 ? await this.chargeService.itemsOfCharges(pending.map((c) => c.id)) : [];
    const startedAtOf = (priceId: number): Date | null => {
      if (priceId === main.id && input.countdownStartedAt !== undefined) return input.countdownStartedAt;
      const holders = new Set(pendingItems.filter((i) => i.priceId === priceId).map((i) => i.chargeId));
      return pending.find((c) => holders.has(c.id))?.createdAt ?? null;
    };
    const items: RecordChargeItemInput[] = prices.map((price, position) => ({
      priceId: price.id,
      productId: products[position].id,
      amount: price.firstPaymentAmount(now, startedAtOf(price.id)).toString(),
      position,
    }));

    // The oldest pending charge of the context that buys exactly these items at these amounts is reused.
    // A one-click charge that is still undecided is not a Checkout to go on with.
    let charge = pending.find((candidate) => {
      if (candidate.kind !== 'checkout') return false;
      const held = pendingItems.filter((i) => i.chargeId === candidate.id).sort((x, y) => x.position - y.position);
      return held.length === items.length && held.every((h, i) =>
        h.priceId === items[i].priceId && h.productId === items[i].productId && h.amount.toString() === items[i].amount);
    }) ?? null;
    if (!charge) {
      const total = Money.fromCents(items.reduce((sum, item) => sum + Money.create(item.amount).toCents(), 0)).toString();
      const superseded = pending.some((c) => c.priceId === main.id);
      charge = await this.newCharge(input, main, total, items);
      await this.chargeEventService.append(charge.id, 'created', {
        amount: total,
        items: items.map(({ priceId, productId, amount }) => ({ priceId, productId, amount })),
        ...(superseded ? { superseded: true } : {}),
      });
      await this.eventBus.publish(chargeCreated(chargeOutcome(charge, await this.chargeService.itemsOf(charge.id))));
    }

    const provider = await this.providerService.findById(main.providerId);
    const config = this.credentials.configFor(provider);
    const gateway = this.gatewayFor(provider.type.toString());
    const customer = await this.paymentCustomerService.ensure(input.payerId, provider);
    const checkout = await gateway.createCheckout(config, {
      ...(main.isRecurring() ? { subscription: this.subscriptionOf(main, items[0].amount) } : {}),
      chargeId: charge.id,
      currencyCode: charge.currencyCode,
      customerReference: customer.customerReference,
      lineItems: items.map((item, i) => ({
        name: products[i].name,
        description: products[i].description,
        amountCents: Money.create(item.amount).toCents(),
      })),
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
    });

    await this.chargeService.setProviderReference(charge.id, checkout.providerReference);
    await this.chargeEventService.append(charge.id, 'checkout_started', {
      kind: checkout.kind,
      providerReference: checkout.providerReference,
    });

    return { charge, checkout };
  }

  /**
   * The subscription the main price starts. The coupon covers what a countdown or expiring price takes off
   * the first invoice; a trial price is always regular, so it has none.
   */
  private subscriptionOf(main: Price, firstPayment: string): SubscriptionCheckout {
    const regularAmountCents = main.regularPrice.toCents();
    const discount = main.trialDays === null ? regularAmountCents - Money.create(firstPayment).toCents() : 0;
    return {
      interval: main.billingInterval!,
      intervalCount: main.billingIntervalCount!,
      regularAmountCents,
      trialDays: main.trialDays,
      firstPaymentDiscountCents: Math.max(0, discount),
    };
  }

  /** A pending charge with its items, in position order (0 is the main item); `amount` is their total. */
  private newCharge(input: StartCheckoutInput, main: Price, total: string, items: RecordChargeItemInput[]): Promise<Charge> {
    return this.chargeService.record({
      contextType: input.context.type,
      contextId: input.context.id,
      metadata: JSON.stringify(input.context.metadata ?? {}),
      payerId: input.payerId,
      priceId: main.id,
      providerId: main.providerId,
      amount: total,
      currencyCode: main.currencyCode,
      ownerId: input.ownerId,
    }, items);
  }

  private gatewayFor(type: string): PaymentGateway {
    if (type === 'Stripe') return this.stripe;
    throw new BadRequestException(`Unsupported provider type: ${type}`);
  }
}
