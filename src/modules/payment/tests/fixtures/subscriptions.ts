import type { Subscription } from '../../domain/models/Subscription';
import { makeSubscription } from './Subscription.generated';

type NewSubscription = Parameters<typeof makeSubscription>[0];

/** An in-memory SubscriptionStore with the conditional writes the lifecycle services rely on. */
export class FakeSubscriptionStore {
  subscriptions: Subscription[] = [];
  /** Makes the next `applyStateIfUnchanged` lose its race, like a concurrent sync that wrote first. */
  loseNextApply: ((row: Subscription) => NewSubscription) | null = null;

  async findById(id: number, ownerId?: number): Promise<Subscription | null> {
    return this.subscriptions.find((s) => s.id === id && (ownerId === undefined || s.ownerId === ownerId)) ?? null;
  }

  /** Newest first (ids break ties), like the real store. */
  async findFiltered(filter: { status?: string }, offset: number, limit: number, ownerId?: number): Promise<{ rows: Subscription[]; total: number }> {
    const rows = this.subscriptions
      .filter((s) => ownerId === undefined || s.ownerId === ownerId)
      .filter((s) => !filter.status || s.status === filter.status)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id);
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }

  async findByReference(subscriptionReference: string): Promise<Subscription | null> {
    return this.subscriptions.find((s) => s.subscriptionReference === subscriptionReference) ?? null;
  }

  async findByFirstChargeId(firstChargeId: number): Promise<Subscription | null> {
    return this.subscriptions.find((s) => s.firstChargeId === firstChargeId) ?? null;
  }

  async createIfAbsent(data: NewSubscription & { subscriptionReference: string }): Promise<{ subscription: Subscription; created: boolean }> {
    const existing = await this.findByReference(data.subscriptionReference);
    if (existing) return { subscription: existing, created: false };
    const subscription = makeSubscription({ ...data, id: this.subscriptions.length + 1 });
    this.subscriptions.push(subscription);
    return { subscription, created: true };
  }

  async applyStateIfUnchanged(previous: Subscription, next: NewSubscription): Promise<boolean> {
    if (this.loseNextApply) {
      const rival = this.loseNextApply;
      this.loseNextApply = null;
      this.replace(previous.id, rival(previous));
    }
    const current = await this.findById(previous.id);
    if (!current || current.status !== previous.status || current.cancelAtPeriodEnd !== previous.cancelAtPeriodEnd) return false;
    this.replace(previous.id, next);
    return true;
  }

  async setFirstPaidChargeIfUnset(id: number, chargeId: number): Promise<boolean> {
    const current = await this.findById(id);
    if (!current || current.firstPaidChargeId !== null) return false;
    this.replace(id, { firstPaidChargeId: chargeId });
    return true;
  }

  async markPaymentFailure(id: number, failureKey: string): Promise<boolean> {
    const current = await this.findById(id);
    if (!current || current.lastPaymentFailureKey === failureKey) return false;
    this.replace(id, { lastPaymentFailureKey: failureKey });
    return true;
  }

  private replace(id: number, changes: NewSubscription): void {
    this.subscriptions = this.subscriptions.map((s) => (s.id === id ? makeSubscription({ ...s, ...changes }) : s));
  }
}
