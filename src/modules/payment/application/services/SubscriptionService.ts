import { BadGatewayException, BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { SubscriptionStore } from '../../infrastructure/stores/SubscriptionStore';
import { ChargeService } from './ChargeService';
import { ChargeSettlementService } from './ChargeSettlementService';
import { ProviderService } from './ProviderService';
import { PurchaseService } from './PurchaseService';
import { PaymentCustomerService } from './PaymentCustomerService';
import type { Charge } from '../../domain/models/Charge';
import type { Subscription } from '../../domain/models/Subscription';
import { Money } from '../../domain/valueObjects/Money';
import { StripeGateway } from '../gateways/StripeGateway';
import type { PaymentGateway, ProviderSubscription } from '../gateways/PaymentGateway';
import { EventBus } from '../../../../shared/events/EventBus';
import {
  subscriptionCanceled, subscriptionEnded, subscriptionPaymentFailed, subscriptionStarted,
  type SubscriptionOutcome,
} from '../events/SubscriptionEvents';
import { ProviderCredentials } from './ProviderCredentials';

/** What the provider reports about a subscription's life. */
export type SubscriptionState = Pick<ProviderSubscription, 'status' | 'currentPeriodEnd' | 'cancelAtPeriodEnd'>;

const STATUSES = ['incomplete', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'incomplete_expired'];
const ENDED_STATUSES = ['canceled', 'unpaid', 'incomplete_expired'];

/** Whose subscriptions a command may touch: an owner's or one payer's. */
export interface SubscriptionScope { ownerId?: number; payerId?: number }

function hasEnded(subscription: Subscription): boolean {
  return subscription.endedAt !== null || ENDED_STATUSES.includes(subscription.status);
}

/** The lifecycle of a subscription started through Checkout: it starts, follows the provider's state, and is announced once at each turn. */
@Injectable()
export class SubscriptionService {
  private readonly logger = new Logger(SubscriptionService.name);
  private readonly stripe = new StripeGateway();

  constructor(
    private readonly subscriptionStore: SubscriptionStore,
    private readonly chargeService: ChargeService,
    private readonly settlement: ChargeSettlementService,
    private readonly providerService: ProviderService,
    private readonly purchaseService: PurchaseService,
    private readonly paymentCustomerService: PaymentCustomerService,
    private readonly eventBus: EventBus,
    private readonly credentials: ProviderCredentials,
  ) {}

  async findByReference(subscriptionReference: string): Promise<Subscription | null> {
    return this.subscriptionStore.findByReference(subscriptionReference);
  }

  /**
   * A Checkout in subscription mode completed: stores the subscription, ties the charge's purchase to
   * it, and keeps its card. Safe to run again for the same subscription (a webhook replay): only the
   * first run announces `payment.subscription.started`.
   */
  async start(charge: Charge, subscriptionReference: string): Promise<Subscription> {
    const provider = await this.providerService.findById(charge.providerId);
    const remote = await this.gatewayFor(provider.type.toString())
      .retrieveSubscription(this.credentials.configFor(provider), subscriptionReference);
    if (!STATUSES.includes(remote.status)) {
      throw new BadRequestException(`Unsupported subscription status: ${remote.status}`);
    }
    const main = (await this.chargeService.itemsOf(charge.id)).find((item) => item.position === 0);
    if (!main) throw new NotFoundException(`Charge #${charge.id} has no items`);

    const { subscription, created } = await this.subscriptionStore.createIfAbsent({
      payerId: charge.payerId,
      productId: main.productId,
      priceId: main.priceId,
      providerId: charge.providerId,
      firstChargeId: charge.id,
      firstPaidChargeId: null,
      subscriptionReference,
      status: remote.status,
      currentPeriodEnd: remote.currentPeriodEnd,
      cancelAtPeriodEnd: remote.cancelAtPeriodEnd,
      canceledAt: null,
      endedAt: null,
      lastPaymentFailureKey: null,
      ownerId: charge.ownerId,
    });

    await this.purchaseService.linkSubscription(charge.id, main.productId, subscription.id);
    if (remote.latestPaymentIntent) await this.chargeService.setPaymentReference(charge.id, remote.latestPaymentIntent);
    if (charge.amount.toCents() > 0) await this.subscriptionStore.setFirstPaidChargeIfUnset(subscription.id, charge.id);
    await this.paymentCustomerService.rememberCardFromSubscription(provider, charge.payerId, remote.paymentMethod);

    if (created) {
      await this.eventBus.publish(subscriptionStarted({
        ...(await this.outcomeOf(subscription, charge)),
        chargeId: charge.id,
        trialEndsAt: remote.status === 'trialing' ? remote.currentPeriodEnd : null,
      }));
    }
    return subscription;
  }

  /**
   * A subscription the provider reports that we never recorded: the answer to a one-click start was lost.
   * Adopted only when its reference is unknown and `metadata.chargeId` names a pending one-click charge
   * of the same provider; the charge then settles as paid and the subscription starts, as in the direct path.
   * A charge already paid with no subscription recorded under this reference (an earlier `start` failed) is started again.
   */
  async adoptFromWebhook(
    remote: { id: string; metadata?: Record<string, string> | null },
    providerId: number,
  ): Promise<Subscription | null> {
    if (await this.subscriptionStore.findByReference(remote.id)) return null;
    const chargeId = Number(remote.metadata?.chargeId);
    if (!chargeId) return null;
    let charge: Charge;
    try {
      charge = await this.chargeService.findById(chargeId);
    } catch (error) {
      if (error instanceof NotFoundException) return null;
      throw error;
    }
    if (charge.kind !== 'off_session' || charge.providerId !== providerId) return null;
    // One charge starts one subscription: a notice naming another reference for it changes nothing.
    if (await this.subscriptionStore.findByFirstChargeId(charge.id)) return null;
    const status = charge.status.toString();
    // A charge already paid was settled by an earlier attempt whose `start` failed: the notice sent again finishes it.
    if (status === 'paid') return this.start(charge, remote.id);
    if (status !== 'pending') return null;
    const settled = await this.settlement.settle(charge.id, 'paid', remote.id, { adopted: true, subscription: remote.id });
    return this.start(settled, remote.id);
  }

  /**
   * Follows the provider's state of the subscription. `canceled_at` and `ended_at` are set once, by a
   * write that only the call finding them empty wins, and only that call announces the turn.
   */
  async sync(subscriptionReference: string, state: SubscriptionState): Promise<Subscription | null> {
    if (!STATUSES.includes(state.status)) {
      this.logger.warn(`Subscription ${subscriptionReference}: unsupported status ${state.status}; ignored`);
      return null;
    }
    const canceling = state.cancelAtPeriodEnd || state.status === 'canceled';
    const ending = ENDED_STATUSES.includes(state.status);
    for (let attempt = 0; attempt < 3; attempt++) {
      const previous = await this.subscriptionStore.findByReference(subscriptionReference);
      if (!previous) {
        this.logger.warn(`Subscription ${subscriptionReference} is unknown; ignored`);
        return null;
      }
      const now = new Date();
      // Cancelling at period end and then resuming clears the mark; a canceled subscription keeps it.
      const canceledAt = canceling ? previous.canceledAt ?? now : null;
      const endedAt = ending ? previous.endedAt ?? now : previous.endedAt;
      const moved = await this.subscriptionStore.applyStateIfUnchanged(previous, {
        status: state.status,
        currentPeriodEnd: state.currentPeriodEnd,
        cancelAtPeriodEnd: state.cancelAtPeriodEnd,
        canceledAt,
        endedAt,
      });
      if (!moved) continue;

      const saved = await this.subscriptionStore.findById(previous.id);
      if (!saved) return null;
      const outcome = await this.outcomeOf(saved);
      if (previous.canceledAt === null && canceledAt !== null) {
        const atPeriodEnd = state.status !== 'canceled';
        await this.eventBus.publish(subscriptionCanceled({
          ...outcome,
          atPeriodEnd,
          endsAt: atPeriodEnd ? state.currentPeriodEnd : canceledAt,
        }));
      }
      if (previous.endedAt === null && endedAt !== null) {
        await this.eventBus.publish(subscriptionEnded({ ...outcome, endedAt }));
      }
      return saved;
    }
    this.logger.warn(`Subscription ${subscriptionReference}: state changed under us three times; the next notification catches up`);
    return null;
  }

  /** Who may act on a subscription: its owner (the seller), or the payer it belongs to. */
  private async findInScope(id: number, scope: SubscriptionScope): Promise<Subscription> {
    const subscription = await this.subscriptionStore.findById(id, scope.ownerId);
    if (!subscription || (scope.payerId !== undefined && subscription.payerId !== scope.payerId)) {
      throw new NotFoundException(`Subscription #${id} not found`);
    }
    return subscription;
  }

  /**
   * Cancels at the end of the paid period, or (owner only) right now. The provider is called first; then
   * the flips are written the way `sync` writes them, so the webhook that follows finds them done and
   * announces nothing more.
   */
  async cancel(id: number, when: 'period_end' | 'now', scope: SubscriptionScope): Promise<Subscription> {
    const subscription = await this.findInScope(id, scope);
    if (hasEnded(subscription)) throw new ConflictException('This subscription has already ended');
    if (when === 'period_end' && subscription.cancelAtPeriodEnd) {
      throw new ConflictException('This subscription is already set to cancel');
    }
    const provider = await this.providerService.findById(subscription.providerId);
    const gateway = this.gatewayFor(provider.type.toString());
    const config = this.credentials.configFor(provider);
    try {
      if (when === 'period_end') {
        await gateway.updateSubscription(config, subscription.subscriptionReference, { cancelAtPeriodEnd: true });
      } else {
        await gateway.cancelSubscription(config, subscription.subscriptionReference);
      }
    } catch (error) {
      this.logger.warn(`Stripe refused the cancellation: ${(error as Error).message}`);
      throw new BadGatewayException('Stripe refused the cancellation');
    }

    for (let attempt = 0; attempt < 3; attempt++) {
      const previous = (await this.subscriptionStore.findById(id)) ?? subscription;
      const now = new Date();
      const canceledAt = previous.canceledAt ?? now;
      const endedAt = when === 'now' ? previous.endedAt ?? now : previous.endedAt;
      const moved = await this.subscriptionStore.applyStateIfUnchanged(previous, {
        status: when === 'now' ? 'canceled' : previous.status,
        currentPeriodEnd: previous.currentPeriodEnd,
        cancelAtPeriodEnd: when === 'now' ? previous.cancelAtPeriodEnd : true,
        canceledAt,
        endedAt,
      });
      if (!moved) continue;

      const saved = (await this.subscriptionStore.findById(id)) ?? previous;
      const outcome = await this.outcomeOf(saved);
      if (previous.canceledAt === null) {
        await this.eventBus.publish(subscriptionCanceled({
          ...outcome,
          atPeriodEnd: when === 'period_end',
          endsAt: when === 'period_end' ? previous.currentPeriodEnd : canceledAt,
        }));
      }
      if (previous.endedAt === null && endedAt !== null) {
        await this.eventBus.publish(subscriptionEnded({ ...outcome, endedAt }));
      }
      return saved;
    }
    this.logger.warn(`Subscription #${id}: state changed under us three times; the next notification catches up`);
    return (await this.subscriptionStore.findById(id)) ?? subscription;
  }

  /** Takes back a cancel at period end, before the period ends. Announces nothing. */
  async resume(id: number, scope: SubscriptionScope): Promise<Subscription> {
    const subscription = await this.findInScope(id, scope);
    if (!subscription.cancelAtPeriodEnd || hasEnded(subscription)) {
      throw new ConflictException("This subscription can't be resumed");
    }
    const provider = await this.providerService.findById(subscription.providerId);
    try {
      await this.gatewayFor(provider.type.toString())
        .updateSubscription(this.credentials.configFor(provider), subscription.subscriptionReference, { cancelAtPeriodEnd: false });
    } catch (error) {
      this.logger.warn(`Stripe refused the resume: ${(error as Error).message}`);
      throw new BadGatewayException('Stripe refused the resume');
    }

    for (let attempt = 0; attempt < 3; attempt++) {
      const previous = (await this.subscriptionStore.findById(id)) ?? subscription;
      const moved = await this.subscriptionStore.applyStateIfUnchanged(previous, {
        status: previous.status,
        currentPeriodEnd: previous.currentPeriodEnd,
        cancelAtPeriodEnd: false,
        canceledAt: null,
        endedAt: previous.endedAt,
      });
      if (moved) break;
    }
    return (await this.subscriptionStore.findById(id)) ?? subscription;
  }

  /** A renewal payment failed. Published once per failed attempt, however often the provider repeats the notice. */
  async recordPaymentFailed(
    subscriptionReference: string,
    failure: { invoiceId: string; attemptCount: number; amountCents: number; currencyCode: string },
  ): Promise<void> {
    const subscription = await this.subscriptionStore.findByReference(subscriptionReference);
    if (!subscription) {
      this.logger.warn(`Failed payment for unknown subscription ${subscriptionReference}; ignored`);
      return;
    }
    const failureKey = `${failure.invoiceId}:${failure.attemptCount}`;
    if (!(await this.subscriptionStore.markPaymentFailure(subscription.id, failureKey))) return;
    await this.eventBus.publish(subscriptionPaymentFailed({
      ...(await this.outcomeOf(subscription)),
      amount: Money.fromCents(failure.amountCents).toString(),
      currencyCode: failure.currencyCode,
      attemptCount: failure.attemptCount,
      failureKey,
    }));
  }

  /** The common part of every subscription event; the context is the charge that started the subscription. */
  async outcomeOf(subscription: Subscription, firstCharge?: Charge): Promise<SubscriptionOutcome> {
    const charge = firstCharge ?? (await this.chargeService.findById(subscription.firstChargeId));
    return {
      subscriptionId: subscription.id,
      payerId: subscription.payerId,
      productId: subscription.productId,
      priceId: subscription.priceId,
      ownerId: subscription.ownerId,
      status: subscription.status,
      contextType: charge.contextType,
      contextId: charge.contextId,
      metadata: charge.metadata.toJSON(),
    };
  }

  private gatewayFor(type: string): PaymentGateway {
    if (type === 'Stripe') return this.stripe;
    throw new BadRequestException(`Unsupported provider type: ${type}`);
  }
}
