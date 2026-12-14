import { domainEvent } from '../../../../shared/events/EventBus';

export const SUBSCRIPTION_STARTED = 'payment.subscription.started';
export const SUBSCRIPTION_RENEWED = 'payment.subscription.renewed';
export const SUBSCRIPTION_PAYMENT_FAILED = 'payment.subscription.payment_failed';
export const SUBSCRIPTION_CANCELED = 'payment.subscription.canceled';
export const SUBSCRIPTION_ENDED = 'payment.subscription.ended';

/** What every subscription event says. `contextType`/`contextId`/`metadata` are those of the charge that started the subscription. */
export interface SubscriptionOutcome {
  subscriptionId: number;
  payerId: number;
  productId: number;
  priceId: number;
  ownerId: number;
  status: string;
  contextType: string;
  contextId: number;
  metadata: unknown;
}

export interface SubscriptionStartedPayload extends SubscriptionOutcome {
  chargeId: number;
  /** When the free trial ends; null when there is none. */
  trialEndsAt: Date | null;
}

export interface SubscriptionRenewedPayload extends SubscriptionOutcome {
  chargeId: number;
  amount: string;
  currencyCode: string;
}

export interface SubscriptionPaymentFailedPayload extends SubscriptionOutcome {
  amount: string;
  currencyCode: string;
  attemptCount: number;
  /** `<invoiceId>:<attemptCount>`: one per failed attempt. */
  failureKey: string;
}

export interface SubscriptionCanceledPayload extends SubscriptionOutcome {
  /** The cancellation takes effect at the end of the paid period. */
  atPeriodEnd: boolean;
  endsAt: Date | null;
}

export interface SubscriptionEndedPayload extends SubscriptionOutcome {
  endedAt: Date;
}

export const subscriptionStarted = (payload: SubscriptionStartedPayload) => domainEvent(SUBSCRIPTION_STARTED, payload);
export const subscriptionRenewed = (payload: SubscriptionRenewedPayload) => domainEvent(SUBSCRIPTION_RENEWED, payload);
export const subscriptionPaymentFailed = (payload: SubscriptionPaymentFailedPayload) => domainEvent(SUBSCRIPTION_PAYMENT_FAILED, payload);
export const subscriptionCanceled = (payload: SubscriptionCanceledPayload) => domainEvent(SUBSCRIPTION_CANCELED, payload);
export const subscriptionEnded = (payload: SubscriptionEndedPayload) => domainEvent(SUBSCRIPTION_ENDED, payload);

export type SubscriptionStarted = ReturnType<typeof subscriptionStarted>;
export type SubscriptionRenewed = ReturnType<typeof subscriptionRenewed>;
export type SubscriptionPaymentFailed = ReturnType<typeof subscriptionPaymentFailed>;
export type SubscriptionCanceled = ReturnType<typeof subscriptionCanceled>;
export type SubscriptionEnded = ReturnType<typeof subscriptionEnded>;
