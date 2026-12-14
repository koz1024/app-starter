import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ProductProviderRefStore } from '../../infrastructure/stores/ProductProviderRefStore';
import { ProductProviderRef } from '../../domain/models/ProductProviderRef';
import type { Product } from '../../domain/models/Product';
import type { Provider } from '../../domain/models/Provider';
import { StripeGateway } from '../gateways/StripeGateway';
import type { PaymentGateway } from '../gateways/PaymentGateway';
import { ProviderCredentials } from './ProviderCredentials';

/** The provider's own record of a product, which a subscription started without Checkout needs. */
@Injectable()
export class ProductProviderRefService {
  private readonly stripe = new StripeGateway();

  constructor(
    private readonly productProviderRefStore: ProductProviderRefStore,
    private readonly credentials: ProviderCredentials,
  ) {}

  /**
   * The provider's reference for the product: found, or created there and stored (a race re-reads the winner).
   * A later rename of the product is not pushed to the provider.
   */
  async ensure(product: Product, provider: Provider): Promise<string> {
    const existing = await this.productProviderRefStore.findByKey(provider.id, product.id);
    if (existing) return existing.productReference;

    const gateway = this.gatewayFor(provider.type.toString());
    const productReference = await gateway.createProduct(this.credentials.configFor(provider), {
      name: product.name,
      description: product.description,
    });
    await this.productProviderRefStore.insertIgnore({
      productId: product.id,
      providerId: provider.id,
      refKey: ProductProviderRef.keyFor(provider.id, product.id),
      productReference,
      ownerId: product.ownerId,
    });
    const stored = await this.productProviderRefStore.findByKey(provider.id, product.id);
    if (!stored) throw new Error('Failed to retrieve created product reference');
    return stored.productReference;
  }

  private gatewayFor(type: string): PaymentGateway {
    if (type === 'Stripe') return this.stripe;
    throw new BadRequestException(`Unsupported provider type: ${type}`);
  }
}
