import { BadGatewayException, BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PaymentCustomerStore } from '../../infrastructure/stores/PaymentCustomerStore';
import { ProviderService } from './ProviderService';
import { StripeGateway } from '../gateways/StripeGateway';
import type { PaymentGateway } from '../gateways/PaymentGateway';
import { ProviderCredentials } from './ProviderCredentials';

/** The provider's customer portal, where a payer updates their card and sees invoices. */
@Injectable()
export class BillingPortalService {
  private readonly logger = new Logger(BillingPortalService.name);
  private readonly stripe = new StripeGateway();

  constructor(
    private readonly customers: PaymentCustomerStore,
    private readonly providerService: ProviderService,
    private readonly credentials: ProviderCredentials,
  ) {}

  /** The portal link for the payer, or null when they have no billing details with this owner. */
  async urlFor(payerId: number, ownerId: number, returnUrl: string): Promise<string | null> {
    const customer = await this.customers.findLatestForOwner(payerId, ownerId);
    if (!customer) return null;
    const provider = await this.providerService.findById(customer.providerId);
    const config = this.credentials.configFor(provider);
    const gateway = this.gatewayFor(provider.type.toString());
    try {
      return await gateway.createPortalSession(config, { customerReference: customer.customerReference, returnUrl });
    } catch (error) {
      this.logger.warn(`Stripe refused the billing portal: ${(error as Error).message}`);
      throw new BadGatewayException('Stripe refused the billing portal');
    }
  }

  private gatewayFor(type: string): PaymentGateway {
    if (type === 'Stripe') return this.stripe;
    throw new BadRequestException(`Unsupported provider type: ${type}`);
  }
}
