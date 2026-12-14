import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { stripeCheckoutParams, stripeFirstPaymentCoupon, stripeLineItems, stripeOffSessionIntent, stripeOffSessionSubscriptionParams, stripeRefundParams } from '../../application/gateways/StripeGateway';

describe('stripeLineItems', () => {
  it('names the line item after the product, in the lower-cased currency, one unit at the item amount', () => {
    const [item] = stripeLineItems({
      currencyCode: 'USD',
      lineItems: [{ name: 'Pro plan', description: 'Everything unlocked', amountCents: 1999 }],
    });

    assert.deepEqual(item, {
      quantity: 1,
      price_data: {
        currency: 'usd',
        unit_amount: 1999,
        product_data: { name: 'Pro plan', description: 'Everything unlocked' },
      },
    });
  });

  it('sends no description when it is null, empty or blank', () => {
    for (const description of [null, '', '   ']) {
      const [item] = stripeLineItems({ currencyCode: 'EUR', lineItems: [{ name: 'Pro', description, amountCents: 100 }] });
      assert.deepEqual(item.price_data?.product_data, { name: 'Pro' }, JSON.stringify(description));
    }
  });

  it('maps every line item', () => {
    const items = stripeLineItems({
      currencyCode: 'USD',
      lineItems: [{ name: 'A', description: null, amountCents: 100 }, { name: 'B', description: 'b', amountCents: 250 }],
    });

    assert.deepEqual(items.map((i) => [i.price_data?.product_data?.name, i.price_data?.unit_amount]), [['A', 100], ['B', 250]]);
  });
});

describe('stripeCheckoutParams', () => {
  const request = {
    chargeId: 3, currencyCode: 'USD', lineItems: [{ name: 'Pro', description: null, amountCents: 100 }],
    successUrl: 'https://x/ok', cancelUrl: 'https://x/no',
  };

  it('puts the payer on the customer and keeps the card for off-session charges', () => {
    const params = stripeCheckoutParams({ ...request, customerReference: 'cus_8' });

    assert.equal(params.mode, 'payment');
    assert.equal(params.customer, 'cus_8');
    assert.equal(params.payment_intent_data?.setup_future_usage, 'off_session');
  });

  it('still carries the charge id on the session and on the payment intent', () => {
    const params = stripeCheckoutParams({ ...request, customerReference: 'cus_8' });

    assert.deepEqual(params.metadata, { chargeId: '3' });
    assert.deepEqual(params.payment_intent_data?.metadata, { chargeId: '3' });
  });

  it('asks for no saved card when there is no customer', () => {
    const params = stripeCheckoutParams(request);

    assert.equal(params.customer, undefined);
    assert.equal(params.payment_intent_data?.setup_future_usage, undefined);
  });
});

describe('stripeOffSessionIntent', () => {
  const request = {
    customerReference: 'cus_8', paymentMethodReference: 'pm_1', amountCents: 6700, currencyCode: 'USD', chargeId: 3,
    description: 'SOS pack',
  };

  it('charges the saved card off-session and confirms at once, tagged with the charge id', () => {
    const { params } = stripeOffSessionIntent(request);

    assert.deepEqual(params, {
      amount: 6700, currency: 'usd', customer: 'cus_8', payment_method: 'pm_1', off_session: true, confirm: true,
      description: 'SOS pack', metadata: { chargeId: '3' },
    });
  });

  it('uses one idempotency key per charge, so a retry can not charge twice', () => {
    assert.equal(stripeOffSessionIntent(request).options.idempotencyKey, 'charge-3');
    assert.equal(stripeOffSessionIntent({ ...request, chargeId: 4 }).options.idempotencyKey, 'charge-4');
  });
});

describe('stripeRefundParams', () => {
  it('refunds the amount of the PaymentIntent, with the idempotency key', () => {
    const { params, options } = stripeRefundParams({ paymentIntentReference: 'pi_1', amountCents: 1000, idempotencyKey: 'refund-1-2' });

    assert.deepEqual(params, { payment_intent: 'pi_1', amount: 1000 });
    assert.equal(options.idempotencyKey, 'refund-1-2');
  });
});

describe('stripeCheckoutParams for a subscription', () => {
  const request = {
    chargeId: 3, currencyCode: 'USD',
    lineItems: [
      { name: 'Pro', description: 'All', amountCents: 2000 },
      { name: 'Extra', description: null, amountCents: 500 },
    ],
    successUrl: 'https://x/ok', cancelUrl: 'https://x/no', customerReference: 'cus_8',
    subscription: { interval: 'month', intervalCount: 3, regularAmountCents: 3000, trialDays: null, firstPaymentDiscountCents: 1000 },
  };

  it('runs in subscription mode on the customer, with no setup_future_usage or payment_intent_data', () => {
    const params = stripeCheckoutParams(request);

    assert.equal(params.mode, 'subscription');
    assert.equal(params.customer, 'cus_8');
    assert.equal(params.payment_intent_data, undefined);
    assert.equal(JSON.stringify(params).includes('setup_future_usage'), false);
  });

  it('bills the main line at the regular amount every N intervals and adds the others as one-time lines', () => {
    const [main, extra] = stripeCheckoutParams(request).line_items!;

    assert.equal(main.price_data?.unit_amount, 3000);
    assert.deepEqual(main.price_data?.recurring, { interval: 'month', interval_count: 3 });
    assert.equal(main.price_data?.product_data?.name, 'Pro');
    assert.equal(extra.price_data?.unit_amount, 500);
    assert.equal(extra.price_data?.recurring, undefined);
  });

  it('tags the subscription with the charge id and applies the trial days only when there are some', () => {
    assert.deepEqual(stripeCheckoutParams(request).subscription_data, { metadata: { chargeId: '3' } });
    const trial = stripeCheckoutParams({ ...request, subscription: { ...request.subscription, trialDays: 7 } });
    assert.deepEqual(trial.subscription_data, { trial_period_days: 7, metadata: { chargeId: '3' } });
  });

  it('applies the first-payment coupon once it is made', () => {
    assert.deepEqual(stripeCheckoutParams(request, 'co_1').discounts, [{ coupon: 'co_1' }]);
    assert.equal(stripeCheckoutParams(request).discounts, undefined);
  });

  it('makes a once-only, single-redemption coupon for the discount, and none without one', () => {
    assert.deepEqual(stripeFirstPaymentCoupon(request), { amount_off: 1000, currency: 'usd', duration: 'once', max_redemptions: 1 });
    assert.equal(stripeFirstPaymentCoupon({ ...request, subscription: { ...request.subscription, firstPaymentDiscountCents: 0 } }), null);
    assert.equal(stripeFirstPaymentCoupon({ ...request, subscription: undefined }), null);
  });
});

describe('stripeOffSessionSubscriptionParams', () => {
  const sub = {
    customerReference: 'cus_1', paymentMethodReference: 'pm_1', productReference: 'prod_1', unitAmountCents: 3000,
    currencyCode: 'USD', interval: 'month', intervalCount: 3, trialDays: null, couponReference: null, chargeId: 9,
  };

  it('bills the regular amount against the existing product, on the saved card, with nothing left incomplete', () => {
    const { params } = stripeOffSessionSubscriptionParams(sub);

    assert.equal(params.customer, 'cus_1');
    assert.equal(params.default_payment_method, 'pm_1');
    assert.deepEqual(params.items, [{
      quantity: 1,
      price_data: { currency: 'usd', product: 'prod_1', unit_amount: 3000, recurring: { interval: 'month', interval_count: 3 } },
    }]);
    assert.equal(params.off_session, true);
    assert.equal(params.payment_behavior, 'error_if_incomplete');
  });

  it('tags the subscription with the charge id and keys the call on it, so one charge starts one subscription', () => {
    const { params, options } = stripeOffSessionSubscriptionParams(sub);

    assert.deepEqual(params.metadata, { chargeId: '9' });
    assert.equal(options.idempotencyKey, 'charge-9');
  });

  it('adds the trial days and the first-payment coupon only when there are some', () => {
    const plain = stripeOffSessionSubscriptionParams(sub).params;
    assert.equal(plain.trial_period_days, undefined);
    assert.equal(plain.discounts, undefined);

    const full = stripeOffSessionSubscriptionParams({ ...sub, trialDays: 7, couponReference: 'co_1' }).params;
    assert.equal(full.trial_period_days, 7);
    assert.deepEqual(full.discounts, [{ coupon: 'co_1' }]);
  });
});

describe('StripeGateway subscription commands', () => {
  it('implements the three new gateway methods', async () => {
    const { StripeGateway } = await import('../../application/gateways/StripeGateway');
    const gateway = new StripeGateway();
    for (const method of ['updateSubscription', 'cancelSubscription', 'createPortalSession'] as const) {
      assert.equal(typeof gateway[method], 'function', method);
    }
  });
});
