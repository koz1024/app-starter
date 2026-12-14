import { domainEvent } from '../../../../shared/events/EventBus';
import type { Charge } from '../../domain/models/Charge';
import type { ChargeItem } from '../../domain/models/ChargeItem';

export const CHARGE_CREATED = 'payment.charge.created';
export const CHARGE_PAID = 'payment.charge.paid';
export const CHARGE_FAILED = 'payment.charge.failed';
export const CHARGE_CANCELED = 'payment.charge.canceled';
export const CHARGE_REFUNDED = 'payment.charge.refunded';

/** What is known about a charge once it has settled. `contextType`/`contextId`/`metadata` are as the asking module gave them. */
export interface ChargeOutcome {
  chargeId: number;
  contextType: string;
  contextId: number;
  metadata: unknown;
  payerId: number;
  /** The main item's price. */
  priceId: number;
  /** The charge total. */
  amount: string;
  currencyCode: string;
  ownerId: number;
  /** How the money was asked for: `checkout`, `off_session` (a saved card, one click) or `renewal` (a subscription's invoice). */
  kind: string;
  /** The subscription a renewal belongs to; null otherwise. */
  subscriptionId: number | null;
  /** What the charge buys, in position order; the first is the main item. */
  items: { priceId: number; productId: number; amount: string }[];
}

/** A recorded refund of a charge. `refundedItems` is empty for an amount-only refund made in Stripe. */
export interface ChargeRefundedPayload extends ChargeOutcome {
  refundId: number;
  refundAmount: string;
  /** All that has been refunded on the charge so far. */
  refundedTotal: string;
  /** The whole charge is now refunded. */
  full: boolean;
  refundedItems: { priceId: number; productId: number; amount: string }[];
  source: 'panel' | 'stripe';
}

/** A new pending charge, announced when a checkout starts; a reused pending charge is not announced again. */
export const chargeCreated = (payload: ChargeOutcome) => domainEvent(CHARGE_CREATED, payload);
export const chargePaid = (payload: ChargeOutcome) => domainEvent(CHARGE_PAID, payload);
export const chargeFailed = (payload: ChargeOutcome) => domainEvent(CHARGE_FAILED, payload);
export const chargeCanceled = (payload: ChargeOutcome) => domainEvent(CHARGE_CANCELED, payload);

export const chargeRefunded = (payload: ChargeRefundedPayload) => domainEvent(CHARGE_REFUNDED, payload);

export type ChargeCreated = ReturnType<typeof chargeCreated>;
export type ChargePaid = ReturnType<typeof chargePaid>;
export type ChargeFailed = ReturnType<typeof chargeFailed>;
export type ChargeCanceled = ReturnType<typeof chargeCanceled>;
export type ChargeRefunded = ReturnType<typeof chargeRefunded>;

export function chargeOutcome(charge: Charge, items: ChargeItem[]): ChargeOutcome {
  return {
    chargeId: charge.id,
    contextType: charge.contextType,
    contextId: charge.contextId,
    metadata: charge.metadata.toJSON(),
    payerId: charge.payerId,
    priceId: charge.priceId,
    amount: charge.amount.toString(),
    currencyCode: charge.currencyCode,
    ownerId: charge.ownerId,
    kind: charge.kind,
    subscriptionId: charge.subscriptionId,
    items: [...items]
      .sort((a, b) => a.position - b.position)
      .map((item) => ({ priceId: item.priceId, productId: item.productId, amount: item.amount.toString() })),
  };
}
