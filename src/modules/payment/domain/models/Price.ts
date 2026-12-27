import { Money } from '../valueObjects/Money';
import { PricingType } from '../valueObjects/PricingType';

// Stripe's limit: a billing interval is at most 3 years.
const MAX_INTERVAL_COUNT: Record<string, number> = { day: 1095, week: 156, month: 36, year: 3 };

/** @table(prices) */
export class Price {
  readonly id: number;
  /** @references(payment.Product.id) */
  readonly productId: number;
  /** @references(payment.Provider.id) */
  readonly providerId: number;
  readonly oldPrice: Money | null;
  /** @default(REGULAR) */
  readonly pricingType: PricingType;
  /** @sample(9.99) */
  readonly currentPrice: Money;
  readonly expiresAt: Date | null;
  readonly countdownSeconds: number | null;
  /** @sample(19.99) */
  readonly regularPrice: Money;
  /** @length(3) @pattern([A-Z]{3}) @sample(USD) */
  readonly currencyCode: string;
  /** @length(16) @sample($) */
  readonly currencySymbol: string;
  // Recurring billing: every `billingIntervalCount` `billingInterval`s (day, week, month or year); both null for a one-time price.
  /** @length(8) @pattern(^day$|^week$|^month$|^year$) */
  readonly billingInterval: string | null;
  /** @min(1) */
  readonly billingIntervalCount: number | null;
  // Free trial days of a recurring price.
  /** @min(1) @max(730) */
  readonly trialDays: number | null;
  /** @owner @references(auth.User.id) */
  readonly ownerId: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    productId: number;
    providerId: number;
    oldPrice: string | null;
    pricingType: string;
    currentPrice: string;
    expiresAt: Date | null;
    countdownSeconds: number | null;
    regularPrice: string;
    currencyCode: string;
    currencySymbol: string;
    billingInterval: string | null;
    billingIntervalCount: number | null;
    trialDays: number | null;
    ownerId: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    const pricingType = PricingType.fromExisting(params.pricingType);
    if (pricingType.isExpiring() && params.expiresAt === null) {
      throw new Error('expiresAt is required when pricing type is EXPIRING');
    }
    if (pricingType.isCountdown() && (params.countdownSeconds === null || params.countdownSeconds <= 0)) {
      throw new Error('countdownSeconds must be a positive integer when pricing type is COUNTDOWN');
    }
    const hasInterval = params.billingInterval !== null;
    if (hasInterval !== (params.billingIntervalCount !== null)) {
      throw new Error('billingInterval and billingIntervalCount must be set together');
    }
    if (params.billingInterval !== null && params.billingIntervalCount !== null) {
      const max = MAX_INTERVAL_COUNT[params.billingInterval];
      if (max === undefined) throw new Error(`Invalid billing interval: ${params.billingInterval}`);
      if (!Number.isInteger(params.billingIntervalCount) || params.billingIntervalCount < 1) {
        throw new Error('billingIntervalCount must be a positive integer');
      }
      if (params.billingIntervalCount > max) {
        throw new Error('A billing interval can be at most 3 years');
      }
    }
    if (params.trialDays !== null) {
      if (!hasInterval) throw new Error('A free trial needs a recurring price');
      if (!Number.isInteger(params.trialDays) || params.trialDays < 1 || params.trialDays > 730) {
        throw new Error('trialDays must be between 1 and 730');
      }
      if (!pricingType.isRegular()) {
        throw new Error("A countdown or expiring price can't have a free trial");
      }
    }

    this.id = params.id;
    this.productId = params.productId;
    this.providerId = params.providerId;
    this.oldPrice = params.oldPrice === null ? null : Money.fromExisting(params.oldPrice);
    this.pricingType = pricingType;
    this.currentPrice = Money.fromExisting(params.currentPrice);
    this.expiresAt = params.expiresAt;
    this.countdownSeconds = params.countdownSeconds;
    this.regularPrice = Money.fromExisting(params.regularPrice);
    this.currencyCode = params.currencyCode.trim().toUpperCase();
    this.currencySymbol = params.currencySymbol;
    this.billingInterval = params.billingInterval;
    this.billingIntervalCount = params.billingIntervalCount;
    this.trialDays = params.trialDays;
    this.ownerId = params.ownerId;
    this.createdAt = params.createdAt;
    this.updatedAt = params.updatedAt;
  }

  /**
   * Amount actually charged: promotional `currentPrice` while a countdown or
   * expiry is still active, otherwise `regularPrice`.
   */
  effectiveAmount(now: Date, countdownStartedAt: Date | null): Money {
    if (this.pricingType.isRegular()) return this.regularPrice;
    if (this.pricingType.isExpiring()) {
      if (this.expiresAt && now.getTime() < this.expiresAt.getTime()) return this.currentPrice;
      return this.regularPrice;
    }
    // COUNTDOWN
    const startedAt = countdownStartedAt ?? now;
    const seconds = this.countdownSeconds ?? 0;
    const elapsedMs = now.getTime() - startedAt.getTime();
    if (elapsedMs < seconds * 1000) return this.currentPrice;
    return this.regularPrice;
  }

  isRecurring(): boolean {
    return this.billingInterval !== null;
  }

  /** What the first payment is: `0.00` with a free trial, otherwise `effectiveAmount` (the discount covers only this payment). */
  firstPaymentAmount(now: Date, countdownStartedAt: Date | null): Money {
    if (this.trialDays !== null) return Money.fromCents(0);
    return this.effectiveAmount(now, countdownStartedAt);
  }

  /** `every month`, `every 3 weeks`, `every month · 7-day free trial`; null for a one-time price. */
  billingLabel(): string | null {
    if (this.billingInterval === null || this.billingIntervalCount === null) return null;
    const every = this.billingIntervalCount === 1
      ? `every ${this.billingInterval}`
      : `every ${this.billingIntervalCount} ${this.billingInterval}s`;
    return this.trialDays === null ? every : `${every} · ${this.trialDays}-day free trial`;
  }

  displayLabel(): string {
    const base = `${this.currencySymbol}${this.currentPrice.toString()} ${this.currencyCode} (${this.pricingType.toString()})`;
    const billing = this.billingLabel();
    return billing === null ? base : `${base} ${billing}`;
  }

  withUpdates(updates: Partial<{
    productId: number;
    providerId: number;
    oldPrice: string | null;
    pricingType: string;
    currentPrice: string;
    expiresAt: Date | null;
    countdownSeconds: number | null;
    regularPrice: string;
    currencyCode: string;
    currencySymbol: string;
    billingInterval: string | null;
    billingIntervalCount: number | null;
    trialDays: number | null;
  }>): Price {
    return new Price({
      id: this.id,
      productId: updates.productId ?? this.productId,
      providerId: updates.providerId ?? this.providerId,
      oldPrice: updates.oldPrice !== undefined ? updates.oldPrice : (this.oldPrice ? this.oldPrice.toString() : null),
      pricingType: updates.pricingType ?? this.pricingType.toString(),
      currentPrice: updates.currentPrice ?? this.currentPrice.toString(),
      expiresAt: updates.expiresAt !== undefined ? updates.expiresAt : this.expiresAt,
      countdownSeconds: updates.countdownSeconds !== undefined ? updates.countdownSeconds : this.countdownSeconds,
      regularPrice: updates.regularPrice ?? this.regularPrice.toString(),
      currencyCode: updates.currencyCode ?? this.currencyCode,
      currencySymbol: updates.currencySymbol ?? this.currencySymbol,
      billingInterval: updates.billingInterval !== undefined ? updates.billingInterval : this.billingInterval,
      billingIntervalCount: updates.billingIntervalCount !== undefined ? updates.billingIntervalCount : this.billingIntervalCount,
      trialDays: updates.trialDays !== undefined ? updates.trialDays : this.trialDays,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: new Date(),
    });
  }

  toJSON() {
    return {
      id: this.id,
      productId: this.productId,
      providerId: this.providerId,
      oldPrice: this.oldPrice ? this.oldPrice.toString() : null,
      pricingType: this.pricingType.toString(),
      currentPrice: this.currentPrice.toString(),
      expiresAt: this.expiresAt,
      countdownSeconds: this.countdownSeconds,
      regularPrice: this.regularPrice.toString(),
      currencyCode: this.currencyCode,
      currencySymbol: this.currencySymbol,
      billingInterval: this.billingInterval,
      billingIntervalCount: this.billingIntervalCount,
      trialDays: this.trialDays,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
