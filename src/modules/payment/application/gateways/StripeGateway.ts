import Stripe from 'stripe';
import type {
  CheckoutRequest, CheckoutSession, OffSessionChargeRequest, OffSessionChargeResult, OffSessionSubscriptionRequest, OffSessionSubscriptionResult, PaymentGateway, ProviderSubscription, RefundRequest, SavedPaymentMethod,
} from './PaymentGateway';

function readString(config: Record<string, unknown>, key: string): string {
  const value = config[key];
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Stripe config is missing ${key}`);
  }
  return value.trim();
}

/** The checkout's line items as Stripe takes them: one unit each, named after the product; the description only when not blank. */
export function stripeLineItems(request: Pick<CheckoutRequest, 'currencyCode' | 'lineItems'>): Stripe.Checkout.SessionCreateParams.LineItem[] {
  return request.lineItems.map((item) => ({
    quantity: 1,
    price_data: {
      currency: request.currencyCode.toLowerCase(),
      unit_amount: item.amountCents,
      product_data: {
        name: item.name,
        ...(item.description && item.description.trim() ? { description: item.description } : {}),
      },
    },
  }));
}

/**
 * The parameters of a Checkout Session. Payment mode takes the customer and keeps the card for later off-session
 * charges; a recurring main price makes it subscription mode, where the card is kept by Stripe itself
 * (`setup_future_usage` is payment-mode only). `couponId` is the one-time first-payment discount, made beforehand.
 */
export function stripeCheckoutParams(request: CheckoutRequest, couponId?: string): Stripe.Checkout.SessionCreateParams {
  const common = {
    success_url: request.successUrl,
    cancel_url: request.cancelUrl,
    ...(request.customerReference ? { customer: request.customerReference } : {}),
    metadata: { chargeId: String(request.chargeId) },
  };
  const sub = request.subscription;
  if (!sub) {
    return {
      mode: 'payment',
      line_items: stripeLineItems(request),
      ...common,
      payment_intent_data: {
        // A declined card is reported on the PaymentIntent, which has no link back to the session.
        metadata: { chargeId: String(request.chargeId) },
        // Stripe shows its consent note and keeps the card on the customer for one-click charges.
        ...(request.customerReference ? { setup_future_usage: 'off_session' as const } : {}),
      },
    };
  }
  const [main, ...addOns] = stripeLineItems(request);
  const mainItem: Stripe.Checkout.SessionCreateParams.LineItem = {
    quantity: 1,
    price_data: {
      currency: request.currencyCode.toLowerCase(),
      unit_amount: sub.regularAmountCents,
      recurring: { interval: sub.interval as Stripe.Checkout.SessionCreateParams.LineItem.PriceData.Recurring.Interval, interval_count: sub.intervalCount },
      product_data: main.price_data!.product_data!,
    },
  };
  return {
    mode: 'subscription',
    line_items: [mainItem, ...addOns],
    ...common,
    subscription_data: {
      ...(sub.trialDays !== null ? { trial_period_days: sub.trialDays } : {}),
      metadata: { chargeId: String(request.chargeId) },
    },
    ...(couponId ? { discounts: [{ coupon: couponId }] } : {}),
  };
}

/** The coupon that takes the first-payment discount off the first invoice, once. */
export function stripeFirstPaymentCoupon(request: CheckoutRequest): Stripe.CouponCreateParams | null {
  const discount = request.subscription?.firstPaymentDiscountCents ?? 0;
  if (discount <= 0) return null;
  return { amount_off: discount, currency: request.currencyCode.toLowerCase(), duration: 'once', max_redemptions: 1 };
}

/** The off-session PaymentIntent for a saved card, and the idempotency key that stops one charge being made twice. */
export function stripeOffSessionIntent(request: OffSessionChargeRequest): {
  params: Stripe.PaymentIntentCreateParams;
  options: Stripe.RequestOptions;
} {
  return {
    params: {
      amount: request.amountCents,
      currency: request.currencyCode.toLowerCase(),
      customer: request.customerReference,
      payment_method: request.paymentMethodReference,
      off_session: true,
      confirm: true,
      description: request.description,
      metadata: { chargeId: String(request.chargeId) },
    },
    options: { idempotencyKey: `charge-${request.chargeId}` },
  };
}

/**
 * The Subscriptions API call for a saved card: the product must already exist (`price_data` takes an id, not a
 * name), nothing may be left incomplete (a card that needs the customer is an error, not a pending invoice), and
 * the key stops one charge starting two subscriptions.
 */
export function stripeOffSessionSubscriptionParams(request: OffSessionSubscriptionRequest): {
  params: Stripe.SubscriptionCreateParams;
  options: Stripe.RequestOptions;
} {
  return {
    params: {
      customer: request.customerReference,
      default_payment_method: request.paymentMethodReference,
      items: [{
        quantity: 1,
        price_data: {
          currency: request.currencyCode.toLowerCase(),
          product: request.productReference,
          unit_amount: request.unitAmountCents,
          recurring: {
            interval: request.interval as Stripe.SubscriptionCreateParams.Item.PriceData.Recurring.Interval,
            interval_count: request.intervalCount,
          },
        },
      }],
      ...(request.trialDays !== null ? { trial_period_days: request.trialDays } : {}),
      ...(request.couponReference ? { discounts: [{ coupon: request.couponReference }] } : {}),
      off_session: true,
      payment_behavior: 'error_if_incomplete',
      metadata: { chargeId: String(request.chargeId) },
      expand: ['latest_invoice.payments'],
    },
    options: { idempotencyKey: `charge-${request.chargeId}` },
  };
}

/** The Stripe refund call: an amount of a PaymentIntent, with the key that stops it being made twice. */
export function stripeRefundParams(request: RefundRequest): { params: Stripe.RefundCreateParams; options: Stripe.RequestOptions } {
  return {
    params: { payment_intent: request.paymentIntentReference, amount: request.amountCents },
    options: { idempotencyKey: request.idempotencyKey },
  };
}

export class StripeGateway implements PaymentGateway {
  async createCheckout(config: Record<string, unknown>, request: CheckoutRequest): Promise<CheckoutSession> {
    const stripe = new Stripe(readString(config, 'secretKey'));
    const couponParams = stripeFirstPaymentCoupon(request);
    const coupon = couponParams ? await stripe.coupons.create(couponParams) : null;
    const session = await stripe.checkout.sessions.create(stripeCheckoutParams(request, coupon?.id));
    if (!session.url) throw new Error('Stripe did not return a checkout URL');
    return { kind: 'redirect', redirectUrl: session.url, providerReference: session.id };
  }

  async createCustomer(config: Record<string, unknown>, input: { payerId: number }): Promise<string> {
    const stripe = new Stripe(readString(config, 'secretKey'));
    const customer = await stripe.customers.create({ metadata: { payerId: String(input.payerId) } });
    return customer.id;
  }

  async retrievePaymentMethod(config: Record<string, unknown>, paymentIntentReference: string): Promise<SavedPaymentMethod | null> {
    const stripe = new Stripe(readString(config, 'secretKey'));
    const intent = await stripe.paymentIntents.retrieve(paymentIntentReference, { expand: ['payment_method'] });
    const method = intent.payment_method;
    if (!method || typeof method === 'string' || !method.card) return null;
    return { paymentMethodReference: method.id, brand: method.card.brand, last4: method.card.last4 };
  }

  async chargeOffSession(config: Record<string, unknown>, request: OffSessionChargeRequest): Promise<OffSessionChargeResult> {
    const stripe = new Stripe(readString(config, 'secretKey'));
    try {
      const { params, options } = stripeOffSessionIntent(request);
      const intent = await stripe.paymentIntents.create(params, options);
      if (intent.status === 'succeeded') return { status: 'succeeded', reference: intent.id };
      if (intent.status === 'requires_action' || intent.status === 'requires_payment_method') {
        return { status: 'failed', code: intent.status === 'requires_action' ? 'authentication_required' : null, reference: intent.id };
      }
      throw new Error(`Unexpected PaymentIntent status "${intent.status}"`);
    } catch (error) {
      if (error instanceof Stripe.errors.StripeCardError) {
        return { status: 'failed', code: error.code ?? null, reference: error.payment_intent?.id ?? null };
      }
      throw error;
    }
  }

  async createProduct(config: Record<string, unknown>, input: { name: string; description: string | null }): Promise<string> {
    const stripe = new Stripe(readString(config, 'secretKey'));
    const product = await stripe.products.create({
      name: input.name,
      ...(input.description && input.description.trim() ? { description: input.description } : {}),
    });
    return product.id;
  }

  async createFirstPaymentCoupon(config: Record<string, unknown>, input: { amountCents: number; currencyCode: string }): Promise<string> {
    const stripe = new Stripe(readString(config, 'secretKey'));
    const coupon = await stripe.coupons.create({
      amount_off: input.amountCents,
      currency: input.currencyCode.toLowerCase(),
      duration: 'once',
      max_redemptions: 1,
    });
    return coupon.id;
  }

  async createSubscriptionOffSession(config: Record<string, unknown>, request: OffSessionSubscriptionRequest): Promise<OffSessionSubscriptionResult> {
    const stripe = new Stripe(readString(config, 'secretKey'));
    try {
      const { params, options } = stripeOffSessionSubscriptionParams(request);
      const sub = await stripe.subscriptions.create(params, options);
      const invoice = typeof sub.latest_invoice === 'string' ? null : sub.latest_invoice;
      const intent = invoice?.payments?.data.map((p) => p.payment.payment_intent).find((pi) => pi);
      return {
        status: 'created',
        subscriptionReference: sub.id,
        latestPaymentIntent: !intent ? null : typeof intent === 'string' ? intent : intent.id,
      };
    } catch (error) {
      if (error instanceof Stripe.errors.StripeCardError) return { status: 'failed', code: error.code ?? null };
      throw error;
    }
  }

  async refund(config: Record<string, unknown>, request: RefundRequest): Promise<{ reference: string }> {
    const stripe = new Stripe(readString(config, 'secretKey'));
    const { params, options } = stripeRefundParams(request);
    const refund = await stripe.refunds.create(params, options);
    return { reference: refund.id };
  }

  async paymentIntentOfCheckout(config: Record<string, unknown>, checkoutSessionReference: string): Promise<string | null> {
    const stripe = new Stripe(readString(config, 'secretKey'));
    const session = await stripe.checkout.sessions.retrieve(checkoutSessionReference);
    const intent = session.payment_intent;
    return typeof intent === 'string' ? intent : intent?.id ?? null;
  }

  async paymentIntentOfInvoice(config: Record<string, unknown>, invoiceReference: string): Promise<string | null> {
    const stripe = new Stripe(readString(config, 'secretKey'));
    const invoice = await stripe.invoices.retrieve(invoiceReference, { expand: ['payments'] });
    const legacy = (invoice as unknown as { payment_intent?: string | { id: string } | null }).payment_intent;
    const viaPayments = invoice.payments?.data.map((p) => p.payment.payment_intent).find((pi) => pi);
    const intent = legacy ?? viaPayments;
    return typeof intent === 'string' ? intent : intent?.id ?? null;
  }

  async retrieveSubscription(config: Record<string, unknown>, subscriptionReference: string): Promise<ProviderSubscription> {
    const stripe = new Stripe(readString(config, 'secretKey'));
    const sub = await stripe.subscriptions.retrieve(subscriptionReference, {
      expand: ['default_payment_method', 'latest_invoice.payments'],
    });
    const method = sub.default_payment_method;
    const invoice = typeof sub.latest_invoice === 'string' ? null : sub.latest_invoice;
    const intent = invoice?.payments?.data.map((p) => p.payment.payment_intent).find((pi) => pi !== undefined);
    return {
      ...stripeSubscriptionState(sub),
      paymentMethod: method && typeof method !== 'string' && method.card
        ? { reference: method.id, brand: method.card.brand, last4: method.card.last4 }
        : null,
      latestPaymentIntent: intent === undefined ? null : typeof intent === 'string' ? intent : intent.id,
    };
  }

  async updateSubscription(config: Record<string, unknown>, subscriptionReference: string, change: { cancelAtPeriodEnd: boolean }): Promise<void> {
    const stripe = new Stripe(readString(config, 'secretKey'));
    await stripe.subscriptions.update(subscriptionReference, { cancel_at_period_end: change.cancelAtPeriodEnd });
  }

  async cancelSubscription(config: Record<string, unknown>, subscriptionReference: string): Promise<void> {
    const stripe = new Stripe(readString(config, 'secretKey'));
    await stripe.subscriptions.cancel(subscriptionReference);
  }

  async createPortalSession(config: Record<string, unknown>, input: { customerReference: string; returnUrl: string }): Promise<string> {
    const stripe = new Stripe(readString(config, 'secretKey'));
    const session = await stripe.billingPortal.sessions.create({ customer: input.customerReference, return_url: input.returnUrl });
    return session.url;
  }
}

/** A Stripe subscription's status, period end (the earliest of its items) and cancel flag. */
export function stripeSubscriptionState(sub: Stripe.Subscription): Pick<ProviderSubscription, 'status' | 'currentPeriodEnd' | 'cancelAtPeriodEnd'> {
  const periodEnds = sub.items.data.map((item) => item.current_period_end);
  return {
    status: sub.status,
    currentPeriodEnd: periodEnds.length > 0 ? new Date(Math.min(...periodEnds) * 1000) : null,
    cancelAtPeriodEnd: sub.cancel_at_period_end,
  };
}

export function stripeWebhookSecret(config: Record<string, unknown>): string {
  return readString(config, 'webhookSecret');
}
