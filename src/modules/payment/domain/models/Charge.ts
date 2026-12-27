import { Money } from '../valueObjects/Money';
import { ChargeStatus } from '../valueObjects/ChargeStatus';
import { JsonText } from '../valueObjects/JsonText';

/** @table(charges) @internal */
export class Charge {
  readonly id: number;
  // What the charge is for, named by the module that asked for it (e.g. `order`). Payment never interprets it.
  /** @input(none) @length(32) @sample(order) */
  readonly contextType: string;
  // Id of the thing `contextType` names.
  /** @input(none) */
  readonly contextId: number;
  // Opaque data the asking module wants carried on the charge (e.g. `{ "orderId": 3 }`).
  /** @text @input(none) @sample({}) */
  readonly metadata: JsonText;
  /** @input(none) @references(auth.User.id) */
  readonly payerId: number;
  /** @input(none) @references(payment.Price.id) */
  readonly priceId: number;
  /** @input(none) @references(payment.Provider.id) */
  readonly providerId: number;
  /** @input(none) @sample(9.99) */
  readonly amount: Money;
  /** @input(none) @length(3) @sample(USD) */
  readonly currencyCode: string;
  /** @input(none) @default(pending) */
  readonly status: ChargeStatus;
  // How the money was asked for: `checkout` (a Checkout page), `off_session` (a saved card, no form) or `renewal` (a subscription invoice).
  /** @input(none) @length(16) @pattern(^checkout$|^off_session$|^renewal$) @default(checkout) */
  readonly kind: string;
  /** @input(none) @length(255) */
  readonly providerReference: string | null;
  // The Stripe PaymentIntent id (`pi_…`), what a refund is made against.
  /** @input(none) @length(255) */
  readonly paymentReference: string | null;
  // `none`, `partial` or `full`: how much of the charge has been refunded.
  /** @input(none) @length(16) @pattern(^none$|^partial$|^full$) @default(none) */
  readonly refundState: string;
  /** @input(none) */
  readonly paidAt: Date | null;
  // The subscription a `renewal` charge (or the first charge of a subscription) belongs to.
  /** @input(none) @references(payment.Subscription.id) */
  readonly subscriptionId: number | null;
  /** @owner @references(auth.User.id) */
  readonly ownerId: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    contextType: string;
    contextId: number;
    metadata: string;
    payerId: number;
    priceId: number;
    providerId: number;
    amount: string;
    currencyCode: string;
    status: string;
    kind: string;
    providerReference: string | null;
    paymentReference: string | null;
    refundState: string;
    paidAt: Date | null;
    subscriptionId: number | null;
    ownerId: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    this.id = params.id;
    this.contextType = params.contextType;
    this.contextId = params.contextId;
    this.metadata = JsonText.fromExisting(params.metadata);
    this.payerId = params.payerId;
    this.priceId = params.priceId;
    this.providerId = params.providerId;
    this.amount = Money.fromExisting(params.amount);
    this.currencyCode = params.currencyCode;
    this.status = ChargeStatus.fromExisting(params.status);
    this.kind = params.kind;
    this.providerReference = params.providerReference;
    this.paymentReference = params.paymentReference;
    this.refundState = params.refundState;
    this.paidAt = params.paidAt;
    this.subscriptionId = params.subscriptionId;
    this.ownerId = params.ownerId;
    this.createdAt = params.createdAt;
    this.updatedAt = params.updatedAt;
  }

  withStatus(status: string, extras: Partial<{
    providerReference: string | null;
    paymentReference: string | null;
    refundState: string;
    paidAt: Date | null;
  }> = {}): Charge {
    return new Charge({
      id: this.id,
      contextType: this.contextType,
      contextId: this.contextId,
      metadata: this.metadata.toString(),
      payerId: this.payerId,
      priceId: this.priceId,
      providerId: this.providerId,
      amount: this.amount.toString(),
      currencyCode: this.currencyCode,
      status,
      kind: this.kind,
      providerReference: extras.providerReference !== undefined
        ? extras.providerReference
        : this.providerReference,
      paymentReference: extras.paymentReference !== undefined
        ? extras.paymentReference
        : this.paymentReference,
      refundState: extras.refundState !== undefined ? extras.refundState : this.refundState,
      paidAt: extras.paidAt !== undefined ? extras.paidAt : this.paidAt,
      subscriptionId: this.subscriptionId,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: new Date(),
    });
  }

  toJSON() {
    return {
      id: this.id,
      contextType: this.contextType,
      contextId: this.contextId,
      metadata: this.metadata.toJSON(),
      payerId: this.payerId,
      priceId: this.priceId,
      providerId: this.providerId,
      amount: this.amount.toString(),
      currencyCode: this.currencyCode,
      status: this.status.toString(),
      kind: this.kind,
      providerReference: this.providerReference,
      paymentReference: this.paymentReference,
      refundState: this.refundState,
      paidAt: this.paidAt,
      subscriptionId: this.subscriptionId,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
