/** @table(purchases) @internal */
export class Purchase {
  readonly id: number;
  /** @input(none) @references(auth.User.id) */
  readonly payerId: number;
  /** @input(none) @references(payment.Product.id) */
  readonly productId: number;
  /** @input(none) @references(payment.Charge.id) */
  readonly chargeId: number;
  /** @input(none) @references(payment.Price.id) */
  readonly priceId: number;
  // `<chargeId>:<productId>`; the unique key that makes recording a purchase idempotent.
  /** @unique @length(64) @input(none) */
  readonly purchaseKey: string;
  // The subscription this purchase was made by; its access follows the subscription's status.
  /** @input(none) @references(payment.Subscription.id) */
  readonly subscriptionId: number | null;
  /** @owner @references(auth.User.id) */
  readonly ownerId: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    payerId: number;
    productId: number;
    chargeId: number;
    priceId: number;
    purchaseKey: string;
    subscriptionId: number | null;
    ownerId: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    this.id = params.id;
    this.payerId = params.payerId;
    this.productId = params.productId;
    this.chargeId = params.chargeId;
    this.priceId = params.priceId;
    this.purchaseKey = params.purchaseKey;
    this.subscriptionId = params.subscriptionId;
    this.ownerId = params.ownerId;
    this.createdAt = params.createdAt;
    this.updatedAt = params.updatedAt;
  }

  /** The unique key of the purchase of `productId` made by charge `chargeId`. */
  static keyFor(chargeId: number, productId: number): string {
    return `${chargeId}:${productId}`;
  }

  toJSON() {
    return {
      id: this.id,
      payerId: this.payerId,
      productId: this.productId,
      chargeId: this.chargeId,
      priceId: this.priceId,
      purchaseKey: this.purchaseKey,
      subscriptionId: this.subscriptionId,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
