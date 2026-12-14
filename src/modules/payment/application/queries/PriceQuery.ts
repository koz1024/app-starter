import { Injectable } from '@nestjs/common';
import { PriceStore } from '../../infrastructure/stores/PriceStore.js';
import { ProductStore } from '../../infrastructure/stores/ProductStore.js';
import type { Price } from '../../domain/models/Price.js';

/** Read model other modules get instead of the `Price` entity. `label` leads with the product's name when it is known. */
export type PriceView = ReturnType<Price['toJSON']> & { label: string; productName: string | null };

/** What a customer would be charged right now, and how long the offer lasts. */
export interface PriceQuote {
  priceId: number;
  productId: number;
  providerId: number;
  amount: string;
  oldPrice: string | null;
  currencyCode: string;
  currencySymbol: string;
  pricingType: string;
  expiresAt: Date | null;
  countdownSeconds: number | null;
  remainingSeconds: number | null;
  /** Set for a recurring price. `amount` is then the first-payment price before any trial. */
  billingInterval: string | null;
  billingIntervalCount: number | null;
  trialDays: number | null;
  /** `every month · 7-day free trial`; null for a one-time price. */
  billingLabel: string | null;
}

function toView(price: Price, productName: string | null): PriceView {
  const label = productName === null ? price.displayLabel() : `${productName} — ${price.displayLabel()}`;
  return { ...price.toJSON(), label, productName };
}

/**
 * Read-only price lookups for other modules (via `public.ts`). Payment never
 * loads the thing a price is sold for; callers pass price ids they already resolved.
 */
@Injectable()
export class PriceQuery {
  constructor(
    private readonly priceStore: PriceStore,
    private readonly productStore: ProductStore,
  ) {}

  private async toViews(prices: Price[]): Promise<PriceView[]> {
    const products = await this.productStore.findByIds([...new Set(prices.map((p) => p.productId))]);
    const nameById = new Map(products.map((p) => [p.id, p.name]));
    return prices.map((p) => toView(p, nameById.get(p.productId) ?? null));
  }

  async findViewsByIds(ids: number[]): Promise<PriceView[]> {
    return this.toViews(await this.priceStore.findByIds(ids));
  }

  async listViews(ownerId?: number): Promise<PriceView[]> {
    return this.toViews(await this.priceStore.findAll(ownerId));
  }

  /**
   * The amount and countdown state of a price as of `now`. `countdownStartedAt`
   * is when this customer first started checking out (null before that).
   */
  async quote(priceId: number, countdownStartedAt: Date | null, now: Date = new Date()): Promise<PriceQuote | null> {
    const price = await this.priceStore.findById(priceId);
    if (!price) return null;

    const remainingSeconds = price.pricingType.isCountdown() && price.countdownSeconds
      ? Math.max(0, price.countdownSeconds - (
        countdownStartedAt
          ? Math.floor((now.getTime() - countdownStartedAt.getTime()) / 1000)
          : 0
      ))
      : null;

    return {
      priceId: price.id,
      productId: price.productId,
      providerId: price.providerId,
      amount: price.effectiveAmount(now, countdownStartedAt).toString(),
      oldPrice: price.oldPrice ? price.oldPrice.toString() : null,
      currencyCode: price.currencyCode,
      currencySymbol: price.currencySymbol,
      pricingType: price.pricingType.toString(),
      expiresAt: price.expiresAt,
      countdownSeconds: price.countdownSeconds,
      remainingSeconds,
      billingInterval: price.billingInterval,
      billingIntervalCount: price.billingIntervalCount,
      trialDays: price.trialDays,
      billingLabel: price.billingLabel(),
    };
  }
}
