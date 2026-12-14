import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PaymentCustomerStore } from '../../infrastructure/stores/PaymentCustomerStore';
import { PaymentCustomer } from '../../domain/models/PaymentCustomer';
import type { Provider } from '../../domain/models/Provider';
import { StripeGateway } from '../gateways/StripeGateway';
import type { PaymentGateway } from '../gateways/PaymentGateway';
import { ProviderCredentials } from './ProviderCredentials';

/** The provider's customer record per payer, and the card saved on it. */
@Injectable()
export class PaymentCustomerService {
  private readonly logger = new Logger(PaymentCustomerService.name);
  private readonly stripe = new StripeGateway();

  constructor(
    private readonly paymentCustomerStore: PaymentCustomerStore,
    private readonly credentials: ProviderCredentials,
  ) {}

  /** The payer's customer at the provider: found, or created there and stored (a race re-reads the winner). */
  async ensure(payerId: number, provider: Provider): Promise<PaymentCustomer> {
    const existing = await this.paymentCustomerStore.findByKey(provider.id, payerId);
    if (existing) return existing;

    const gateway = this.gatewayFor(provider.type.toString());
    const customerReference = await gateway.createCustomer(this.credentials.configFor(provider), { payerId });
    await this.paymentCustomerStore.insertIgnore({
      payerId,
      providerId: provider.id,
      customerKey: PaymentCustomer.keyFor(provider.id, payerId),
      customerReference,
      paymentMethodReference: null,
      cardBrand: null,
      cardLast4: null,
      ownerId: provider.ownerId,
    });
    const stored = await this.paymentCustomerStore.findByKey(provider.id, payerId);
    if (!stored) throw new Error('Failed to retrieve created payment customer');
    return stored;
  }

  /**
   * Keeps the card a payment was made with for later off-session charges. Never throws: a payment
   * that went through must still settle when the card can't be looked up.
   */
  async rememberCard(provider: Provider, payerId: number, paymentIntentReference: string): Promise<void> {
    try {
      const customer = await this.paymentCustomerStore.findByKey(provider.id, payerId);
      if (!customer) return;
      const gateway = this.gatewayFor(provider.type.toString());
      const method = await gateway.retrievePaymentMethod(this.credentials.configFor(provider), paymentIntentReference);
      if (!method) return;
      await this.paymentCustomerStore.updateCard(customer.id, {
        paymentMethodReference: method.paymentMethodReference,
        cardBrand: method.brand,
        cardLast4: method.last4,
      });
    } catch (error) {
      this.logger.error(`Could not save the card of payer #${payerId} from ${paymentIntentReference}: ${(error as Error).message}`);
    }
  }

  /** Keeps the card a subscription was started with (the provider already named it). Never throws, like `rememberCard`. */
  async rememberCardFromSubscription(
    provider: Provider,
    payerId: number,
    method: { reference: string; brand: string; last4: string } | null,
  ): Promise<void> {
    if (!method) return;
    try {
      const customer = await this.paymentCustomerStore.findByKey(provider.id, payerId);
      if (!customer) return;
      await this.paymentCustomerStore.updateCard(customer.id, {
        paymentMethodReference: method.reference,
        cardBrand: method.brand,
        cardLast4: method.last4,
      });
    } catch (error) {
      this.logger.error(`Could not save the subscription card of payer #${payerId}: ${(error as Error).message}`);
    }
  }

  private gatewayFor(type: string): PaymentGateway {
    if (type === 'Stripe') return this.stripe;
    throw new BadRequestException(`Unsupported provider type: ${type}`);
  }
}
