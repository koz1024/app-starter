/** @table(subscriptions) @internal */
export class Subscription {
  readonly id: number;
  /** @input(none) @references(auth.User.id) */
  readonly payerId: number;
  /** @input(none) @references(payment.Product.id) */
  readonly productId: number;
  /** @input(none) @references(payment.Price.id) */
  readonly priceId: number;
  /** @input(none) @references(payment.Provider.id) */
  readonly providerId: number;
  /** @input(none) @references(payment.Charge.id) */
  readonly firstChargeId: number;
  // The first charge that was actually paid (null during a free trial).
  /** @input(none) @references(payment.Charge.id) */
  readonly firstPaidChargeId: number | null;
  // The Stripe subscription id (`sub_…`).
  /** @unique @length(255) @input(none) */
  readonly subscriptionReference: string;
  // Mirrors Stripe's subscription status.
  /** @input(none) @length(24) @default(incomplete) @pattern(^incomplete$|^trialing$|^active$|^past_due$|^canceled$|^unpaid$|^incomplete_expired$) */
  readonly status: string;
  /** @input(none) */
  readonly currentPeriodEnd: Date | null;
  /** @input(none) @default(false) */
  readonly cancelAtPeriodEnd: boolean;
  /** @input(none) */
  readonly canceledAt: Date | null;
  /** @input(none) */
  readonly endedAt: Date | null;
  // Dedupes the `payment_failed` event: the invoice and attempt of the last failure published.
  /** @input(none) @length(128) */
  readonly lastPaymentFailureKey: string | null;
  /** @owner @references(auth.User.id) */
  readonly ownerId: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    payerId: number;
    productId: number;
    priceId: number;
    providerId: number;
    firstChargeId: number;
    firstPaidChargeId: number | null;
    subscriptionReference: string;
    status: string;
    currentPeriodEnd: Date | null;
    cancelAtPeriodEnd: boolean;
    canceledAt: Date | null;
    endedAt: Date | null;
    lastPaymentFailureKey: string | null;
    ownerId: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    if (!STATUSES.includes(params.status)) throw new Error(`Invalid subscription status: ${params.status}`);
    this.id = params.id;
    this.payerId = params.payerId;
    this.productId = params.productId;
    this.priceId = params.priceId;
    this.providerId = params.providerId;
    this.firstChargeId = params.firstChargeId;
    this.firstPaidChargeId = params.firstPaidChargeId;
    this.subscriptionReference = params.subscriptionReference;
    this.status = params.status;
    this.currentPeriodEnd = params.currentPeriodEnd;
    this.cancelAtPeriodEnd = params.cancelAtPeriodEnd;
    this.canceledAt = params.canceledAt;
    this.endedAt = params.endedAt;
    this.lastPaymentFailureKey = params.lastPaymentFailureKey;
    this.ownerId = params.ownerId;
    this.createdAt = params.createdAt;
    this.updatedAt = params.updatedAt;
  }

  /** Whether the payer holds the product: while trialing, active or past due (a failed renewal keeps access). */
  grantsAccess(): boolean {
    return ACCESS_STATUSES.includes(this.status);
  }

  toJSON() {
    return {
      id: this.id,
      payerId: this.payerId,
      productId: this.productId,
      priceId: this.priceId,
      providerId: this.providerId,
      firstChargeId: this.firstChargeId,
      firstPaidChargeId: this.firstPaidChargeId,
      subscriptionReference: this.subscriptionReference,
      status: this.status,
      currentPeriodEnd: this.currentPeriodEnd,
      cancelAtPeriodEnd: this.cancelAtPeriodEnd,
      canceledAt: this.canceledAt,
      endedAt: this.endedAt,
      lastPaymentFailureKey: this.lastPaymentFailureKey,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}

const STATUSES = ['incomplete', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'incomplete_expired'];
const ACCESS_STATUSES = ['trialing', 'active', 'past_due'];
