import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Money } from '../../domain/valueObjects/Money';
import { ProviderType } from '../../domain/valueObjects/ProviderType';
import { makePrice } from '../fixtures/Price.generated';

describe('Money', () => {
  it('parses two-decimal amounts and converts to cents', () => {
    assert.equal(Money.create('10.00').toCents(), 1000);
    assert.equal(Money.fromCents(199).toString(), '1.99');
  });

  it('rejects invalid amounts', () => {
    assert.throws(() => Money.create('10'), /Invalid money/);
    assert.throws(() => Money.create('10.0'), /Invalid money/);
  });
});

describe('ProviderType', () => {
  it('accepts Stripe', () => {
    assert.equal(ProviderType.create('Stripe').toString(), 'Stripe');
    assert.equal(ProviderType.create('Stripe').isStripe(), true);
  });

  it('rejects unknown types', () => {
    assert.throws(() => ProviderType.create('Paypal'), /Invalid provider type/);
    assert.throws(() => ProviderType.create('CCBill'), /Invalid provider type/);
  });
});

describe('Price.effectiveAmount', () => {
  const now = new Date('2026-01-01T12:00:00Z');

  it('returns regularPrice for REGULAR', () => {
    const price = makePrice({ pricingType: 'REGULAR', currentPrice: '5.00', regularPrice: '9.00' });
    assert.equal(price.effectiveAmount(now, null).toString(), '9.00');
  });

  it('returns currentPrice while a countdown is active', () => {
    const price = makePrice({
      pricingType: 'COUNTDOWN',
      countdownSeconds: 60,
      currentPrice: '5.00',
      regularPrice: '9.00',
    });
    const started = new Date(now.getTime() - 10_000);
    assert.equal(price.effectiveAmount(now, started).toString(), '5.00');
  });

  it('returns regularPrice after countdown expires', () => {
    const price = makePrice({
      pricingType: 'COUNTDOWN',
      countdownSeconds: 60,
      currentPrice: '5.00',
      regularPrice: '9.00',
    });
    const started = new Date(now.getTime() - 120_000);
    assert.equal(price.effectiveAmount(now, started).toString(), '9.00');
  });

  it('returns currentPrice before expiresAt', () => {
    const price = makePrice({
      pricingType: 'EXPIRING',
      expiresAt: new Date('2026-01-02T00:00:00Z'),
      currentPrice: '5.00',
      regularPrice: '9.00',
    });
    assert.equal(price.effectiveAmount(now, null).toString(), '5.00');
  });

  it('returns regularPrice after expiresAt', () => {
    const price = makePrice({
      pricingType: 'EXPIRING',
      expiresAt: new Date('2025-12-01T00:00:00Z'),
      currentPrice: '5.00',
      regularPrice: '9.00',
    });
    assert.equal(price.effectiveAmount(now, null).toString(), '9.00');
  });
});

describe('Price recurring billing', () => {
  const now = new Date('2026-01-01T12:00:00Z');

  it('is one-time without a billing interval', () => {
    const price = makePrice();
    assert.equal(price.isRecurring(), false);
    assert.equal(price.billingLabel(), null);
  });

  it('labels the billing', () => {
    assert.equal(makePrice({ billingInterval: 'month', billingIntervalCount: 1 }).billingLabel(), 'every month');
    assert.equal(makePrice({ billingInterval: 'week', billingIntervalCount: 3 }).billingLabel(), 'every 3 weeks');
    assert.equal(
      makePrice({ billingInterval: 'month', billingIntervalCount: 1, trialDays: 7 }).billingLabel(),
      'every month · 7-day free trial',
    );
  });

  it('appends the billing label to the display label', () => {
    const price = makePrice({ billingInterval: 'month', billingIntervalCount: 1, trialDays: 7 });
    assert.ok(price.displayLabel().endsWith('every month · 7-day free trial'));
    assert.ok(!makePrice().displayLabel().includes('every'));
  });

  it('needs the interval and its count together', () => {
    assert.throws(() => makePrice({ billingInterval: 'month' }), /set together/);
    assert.throws(() => makePrice({ billingIntervalCount: 2 }), /set together/);
  });

  it('allows an interval of at most 3 years', () => {
    makePrice({ billingInterval: 'day', billingIntervalCount: 1095 });
    makePrice({ billingInterval: 'week', billingIntervalCount: 156 });
    makePrice({ billingInterval: 'month', billingIntervalCount: 36 });
    makePrice({ billingInterval: 'year', billingIntervalCount: 3 });
    assert.throws(() => makePrice({ billingInterval: 'day', billingIntervalCount: 1096 }), /3 years/);
    assert.throws(() => makePrice({ billingInterval: 'week', billingIntervalCount: 157 }), /3 years/);
    assert.throws(() => makePrice({ billingInterval: 'month', billingIntervalCount: 37 }), /3 years/);
    assert.throws(() => makePrice({ billingInterval: 'year', billingIntervalCount: 4 }), /3 years/);
  });

  it('rejects an unknown interval or a count below 1', () => {
    assert.throws(() => makePrice({ billingInterval: 'decade', billingIntervalCount: 1 }), /Invalid billing interval/);
    assert.throws(() => makePrice({ billingInterval: 'month', billingIntervalCount: 0 }), /positive integer/);
  });

  it('allows a free trial of 1 to 730 days on a recurring price only', () => {
    makePrice({ billingInterval: 'month', billingIntervalCount: 1, trialDays: 1 });
    makePrice({ billingInterval: 'month', billingIntervalCount: 1, trialDays: 730 });
    assert.throws(() => makePrice({ billingInterval: 'month', billingIntervalCount: 1, trialDays: 0 }), /between 1 and 730/);
    assert.throws(() => makePrice({ billingInterval: 'month', billingIntervalCount: 1, trialDays: 731 }), /between 1 and 730/);
    assert.throws(() => makePrice({ trialDays: 7 }), /needs a recurring price/);
  });

  it("refuses a free trial on a countdown or expiring price", () => {
    const message = /A countdown or expiring price can't have a free trial/;
    assert.throws(() => makePrice({
      pricingType: 'COUNTDOWN', countdownSeconds: 60, billingInterval: 'month', billingIntervalCount: 1, trialDays: 7,
    }), message);
    assert.throws(() => makePrice({
      pricingType: 'EXPIRING', expiresAt: new Date('2027-01-01T00:00:00Z'),
      billingInterval: 'month', billingIntervalCount: 1, trialDays: 7,
    }), message);
  });

  it('keeps the discount for the first payment of a countdown subscription', () => {
    const price = makePrice({
      pricingType: 'COUNTDOWN', countdownSeconds: 60, currentPrice: '5.00', regularPrice: '9.00',
      billingInterval: 'month', billingIntervalCount: 1,
    });
    assert.equal(price.firstPaymentAmount(now, new Date(now.getTime() - 10_000)).toString(), '5.00');
    assert.equal(price.firstPaymentAmount(now, new Date(now.getTime() - 120_000)).toString(), '9.00');
  });

  it('charges 0.00 first with a free trial', () => {
    const price = makePrice({ regularPrice: '9.00', billingInterval: 'month', billingIntervalCount: 1, trialDays: 7 });
    assert.equal(price.firstPaymentAmount(now, null).toString(), '0.00');
  });

  it('withUpdates can clear the recurring fields together, and keeps them when absent', () => {
    const price = makePrice({ billingInterval: 'month', billingIntervalCount: 1, trialDays: 7 });
    const cleared = price.withUpdates({ billingInterval: null, billingIntervalCount: null, trialDays: null });
    assert.equal(cleared.isRecurring(), false);
    assert.equal(price.withUpdates({ currentPrice: '1.00' }).trialDays, 7);
    assert.throws(() => price.withUpdates({ billingInterval: null }), /set together/);
    assert.throws(() => price.withUpdates({ pricingType: 'COUNTDOWN', countdownSeconds: 30 }), /free trial/);
  });
});
