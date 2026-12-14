export interface CheckoutLineItem {
  name: string;
  description: string | null;
  amountCents: number;
}

export interface SubscriptionCheckout {
  interval: string;
  intervalCount: number;
  /** What the subscription bills each period. */
  regularAmountCents: number;
  trialDays: number | null;
  /** Taken off the first invoice only (a countdown or expiring price); 0 for none. */
  firstPaymentDiscountCents: number;
}

export interface CheckoutRequest {
  chargeId: number;
  currencyCode: string;
  lineItems: CheckoutLineItem[];
  /** The provider's customer paying; the card used is saved on it for off-session charges. */
  customerReference?: string;
  /**
   * Set for a recurring main price: the first line item is the subscription, billed at `regularAmountCents`
   * every `intervalCount` `interval`s; the other line items are one-time and go on the first invoice.
   */
  subscription?: SubscriptionCheckout;
  successUrl: string;
  cancelUrl: string;
}

export type CheckoutSession = { kind: 'redirect'; redirectUrl: string; providerReference: string };

export interface OffSessionChargeRequest {
  customerReference: string;
  paymentMethodReference: string;
  amountCents: number;
  currencyCode: string;
  chargeId: number;
  description: string;
}

/** `failed` is a card refusal (`code` is the provider's reason, e.g. `authentication_required`); other errors are thrown. */
export type OffSessionChargeResult =
  | { status: 'succeeded'; reference: string }
  | { status: 'failed'; code: string | null; reference: string | null };

/** A subscription started on a saved card, with no customer present. */
export interface OffSessionSubscriptionRequest {
  customerReference: string;
  paymentMethodReference: string;
  /** The provider's product record (`createProduct`). */
  productReference: string;
  /** What the subscription bills each period. */
  unitAmountCents: number;
  currencyCode: string;
  interval: string;
  intervalCount: number;
  trialDays: number | null;
  /** Taken off the first invoice only (`createFirstPaymentCoupon`); null for none. */
  couponReference: string | null;
  chargeId: number;
}

/** `failed` is a card refusal (`code` is the provider's reason); other errors are thrown. */
export type OffSessionSubscriptionResult =
  | { status: 'created'; subscriptionReference: string; latestPaymentIntent: string | null }
  | { status: 'failed'; code: string | null };

export interface SavedPaymentMethod {
  paymentMethodReference: string;
  brand: string;
  last4: string;
}

export interface RefundRequest {
  paymentIntentReference: string;
  amountCents: number;
  /** Stops one refund action being made twice. */
  idempotencyKey: string;
}

/** A provider's subscription as the app needs it. */
export interface ProviderSubscription {
  status: string;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  paymentMethod: { reference: string; brand: string; last4: string } | null;
  latestPaymentIntent: string | null;
}

export interface PaymentGateway {
  createCheckout(config: Record<string, unknown>, request: CheckoutRequest): Promise<CheckoutSession>;
  createCustomer(config: Record<string, unknown>, input: { payerId: number }): Promise<string>;
  /** The card a payment was made with, or null when it wasn't a card. */
  retrievePaymentMethod(config: Record<string, unknown>, paymentIntentReference: string): Promise<SavedPaymentMethod | null>;
  chargeOffSession(config: Record<string, unknown>, request: OffSessionChargeRequest): Promise<OffSessionChargeResult>;
  /** Refunds part of a payment; throws when the provider refuses. */
  refund(config: Record<string, unknown>, request: RefundRequest): Promise<{ reference: string }>;
  /** The payment a Checkout Session created, or null when it has none (yet). */
  paymentIntentOfCheckout(config: Record<string, unknown>, checkoutSessionReference: string): Promise<string | null>;
  /** The subscription a Checkout Session started, as the provider has it now. */
  /** The payment an invoice was paid with, or null when it has none. */
  paymentIntentOfInvoice(config: Record<string, unknown>, invoiceReference: string): Promise<string | null>;
  /** Creates the provider's product record, which a subscription started without Checkout needs. */
  createProduct(config: Record<string, unknown>, input: { name: string; description: string | null }): Promise<string>;
  /** A coupon that takes `amountCents` off the first invoice, once. */
  createFirstPaymentCoupon(config: Record<string, unknown>, input: { amountCents: number; currencyCode: string }): Promise<string>;
  createSubscriptionOffSession(config: Record<string, unknown>, request: OffSessionSubscriptionRequest): Promise<OffSessionSubscriptionResult>;
  retrieveSubscription(config: Record<string, unknown>, subscriptionReference: string): Promise<ProviderSubscription>;
  /** Sets whether the subscription ends at the close of the paid period. */
  updateSubscription(config: Record<string, unknown>, subscriptionReference: string, change: { cancelAtPeriodEnd: boolean }): Promise<void>;
  /** Ends the subscription now, with no proration refund. */
  cancelSubscription(config: Record<string, unknown>, subscriptionReference: string): Promise<void>;
  /** A link to the provider's customer portal (cards, invoices) for one customer. */
  createPortalSession(config: Record<string, unknown>, input: { customerReference: string; returnUrl: string }): Promise<string>;
}
