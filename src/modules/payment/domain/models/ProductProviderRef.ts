/**
 * The provider's own product record for a product, created the first time a one-click subscription
 * needs it (the Subscriptions API wants an existing product id). One per (provider, product).
 * @table(product_provider_refs) @internal
 */
export class ProductProviderRef {
  readonly id: number;
  /** @immutable @input(none) @references(payment.Product.id) */
  readonly productId: number;
  /** @immutable @input(none) @references(payment.Provider.id) */
  readonly providerId: number;
  // `<providerId>:<productId>`; the unique key that makes creating the reference idempotent.
  /** @unique @length(32) @input(none) */
  readonly refKey: string;
  /** @length(255) @input(none) */
  readonly productReference: string;
  /** @owner @references(auth.User.id) */
  readonly ownerId: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    productId: number;
    providerId: number;
    refKey: string;
    productReference: string;
    ownerId: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    this.id = params.id;
    this.productId = params.productId;
    this.providerId = params.providerId;
    this.refKey = params.refKey;
    this.productReference = params.productReference;
    this.ownerId = params.ownerId;
    this.createdAt = params.createdAt;
    this.updatedAt = params.updatedAt;
  }

  /** The unique key of the reference of product `productId` at provider `providerId`. */
  static keyFor(providerId: number, productId: number): string {
    return `${providerId}:${productId}`;
  }

  toJSON() {
    return {
      id: this.id,
      productId: this.productId,
      providerId: this.providerId,
      refKey: this.refKey,
      productReference: this.productReference,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
