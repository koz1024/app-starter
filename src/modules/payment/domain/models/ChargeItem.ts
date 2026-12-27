import { Money } from '../valueObjects/Money';

/** @table(charge_items) @internal @no-soft-delete */
export class ChargeItem {
  readonly id: number;
  /** @input(none) @references(payment.Charge.id) */
  readonly chargeId: number;
  /** @input(none) @references(payment.Price.id) */
  readonly priceId: number;
  /** @input(none) @references(payment.Product.id) */
  readonly productId: number;
  /** @input(none) @sample(9.99) */
  readonly amount: Money;
  // 0 is the main item.
  /** @input(none) @default(0) */
  readonly position: number;
  // Set when this line has been refunded.
  /** @input(none) */
  readonly refundedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    chargeId: number;
    priceId: number;
    productId: number;
    amount: string;
    position: number;
    refundedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    this.id = params.id;
    this.chargeId = params.chargeId;
    this.priceId = params.priceId;
    this.productId = params.productId;
    this.amount = Money.fromExisting(params.amount);
    this.position = params.position;
    this.refundedAt = params.refundedAt;
    this.createdAt = params.createdAt;
    this.updatedAt = params.updatedAt;
  }

  toJSON() {
    return {
      id: this.id,
      chargeId: this.chargeId,
      priceId: this.priceId,
      productId: this.productId,
      amount: this.amount.toString(),
      position: this.position,
      refundedAt: this.refundedAt,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
