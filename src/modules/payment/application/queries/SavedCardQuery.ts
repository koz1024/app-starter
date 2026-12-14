import { Injectable } from '@nestjs/common';
import { PaymentCustomerStore } from '../../infrastructure/stores/PaymentCustomerStore.js';
import { PriceStore } from '../../infrastructure/stores/PriceStore.js';

/** The card a payer saved for off-session charges. */
export interface SavedCardView {
  brand: string;
  last4: string;
}

/** Read-only saved-card lookups for other modules (via `public.ts`). */
@Injectable()
export class SavedCardQuery {
  constructor(
    private readonly paymentCustomerStore: PaymentCustomerStore,
    private readonly priceStore: PriceStore,
  ) {}

  /** The card the payer saved with the price's provider, or null when none (or the price is gone). */
  async forPrice(payerId: number, priceId: number): Promise<SavedCardView | null> {
    const price = await this.priceStore.findById(priceId);
    if (!price) return null;
    const customer = await this.paymentCustomerStore.findByKey(price.providerId, payerId);
    if (!customer || customer.cardBrand === null || customer.cardLast4 === null || customer.paymentMethodReference === null) return null;
    return { brand: customer.cardBrand, last4: customer.cardLast4 };
  }
}
