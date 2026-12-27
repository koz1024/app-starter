/**
 * The provider's customer record for one payer, and the card they last paid with, so a
 * later charge can be made off-session (one click). One per (provider, payer).
 * @table(payment_customers) @internal
 */
export class PaymentCustomer {
  readonly id: number;
  /** @immutable @input(none) @references(auth.User.id) */
  readonly payerId: number;
  /** @immutable @input(none) @references(payment.Provider.id) */
  readonly providerId: number;
  // `<providerId>:<payerId>`; the unique key that makes creating a customer idempotent.
  /** @unique @length(32) @input(none) */
  readonly customerKey: string;
  /** @length(255) @input(none) */
  readonly customerReference: string;
  /** @length(255) @input(none) */
  readonly paymentMethodReference: string | null;
  /** @length(32) @input(none) */
  readonly cardBrand: string | null;
  /** @length(4) @input(none) */
  readonly cardLast4: string | null;
  /** @owner @references(auth.User.id) */
  readonly ownerId: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    payerId: number;
    providerId: number;
    customerKey: string;
    customerReference: string;
    paymentMethodReference: string | null;
    cardBrand: string | null;
    cardLast4: string | null;
    ownerId: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    this.id = params.id;
    this.payerId = params.payerId;
    this.providerId = params.providerId;
    this.customerKey = params.customerKey;
    this.customerReference = params.customerReference;
    this.paymentMethodReference = params.paymentMethodReference;
    this.cardBrand = params.cardBrand;
    this.cardLast4 = params.cardLast4;
    this.ownerId = params.ownerId;
    this.createdAt = params.createdAt;
    this.updatedAt = params.updatedAt;
  }

  /** The unique key of the customer of `payerId` at provider `providerId`. */
  static keyFor(providerId: number, payerId: number): string {
    return `${providerId}:${payerId}`;
  }

  /** Whether a card was saved for off-session charges. */
  hasSavedCard(): boolean {
    return this.paymentMethodReference !== null;
  }

  toJSON() {
    return {
      id: this.id,
      payerId: this.payerId,
      providerId: this.providerId,
      customerKey: this.customerKey,
      customerReference: this.customerReference,
      paymentMethodReference: this.paymentMethodReference,
      cardBrand: this.cardBrand,
      cardLast4: this.cardLast4,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
