import { Money } from '../valueObjects/Money';

/** @table(charge_refunds) @internal @no-soft-delete */
export class ChargeRefund {
  readonly id: number;
  /** @input(none) @references(payment.Charge.id) */
  readonly chargeId: number;
  // The item this refund covers; null for an amount-only refund made in Stripe.
  /** @input(none) @references(payment.ChargeItem.id) */
  readonly chargeItemId: number | null;
  /** @input(none) @sample(5.00) */
  readonly amount: Money;
  // Where the refund started: `panel` or `stripe` (the dashboard).
  /** @input(none) @length(8) @pattern(^panel$|^stripe$) @sample(panel) */
  readonly source: string;
  /** @input(none) @length(16) @pattern(^pending$|^succeeded$|^failed$) @default(pending) */
  readonly status: string;
  // The Stripe refund id (`re_…`).
  /** @input(none) @length(255) */
  readonly providerReference: string | null;
  /** @owner @references(auth.User.id) */
  readonly ownerId: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    chargeId: number;
    chargeItemId: number | null;
    amount: string;
    source: string;
    status: string;
    providerReference: string | null;
    ownerId: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    this.id = params.id;
    this.chargeId = params.chargeId;
    this.chargeItemId = params.chargeItemId;
    this.amount = Money.fromExisting(params.amount);
    this.source = params.source;
    this.status = params.status;
    this.providerReference = params.providerReference;
    this.ownerId = params.ownerId;
    this.createdAt = params.createdAt;
    this.updatedAt = params.updatedAt;
  }

  toJSON() {
    return {
      id: this.id,
      chargeId: this.chargeId,
      chargeItemId: this.chargeItemId,
      amount: this.amount.toString(),
      source: this.source,
      status: this.status,
      providerReference: this.providerReference,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
