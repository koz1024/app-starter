import { Subscription } from '../../domain/models/Subscription';

export const FIXTURE_OWNER_ID = 42;

export function makeSubscription(overrides: Partial<{
  id: number;
  payerId: number;
  productId: number;
  priceId: number;
  providerId: number;
  firstChargeId: number;
  firstPaidChargeId: number | null;
  subscriptionReference: string;
  status: string;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: Date | null;
  endedAt: Date | null;
  lastPaymentFailureKey: string | null;
  ownerId: number;
  createdAt: Date;
  updatedAt: Date;
}> = {}): Subscription {
  return new Subscription({
    id: 1,
    payerId: 1,
    productId: 1,
    priceId: 1,
    providerId: 1,
    firstChargeId: 1,
    firstPaidChargeId: null,
    subscriptionReference: 'sample-subscription-reference',
    status: 'incomplete',
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    canceledAt: null,
    endedAt: null,
    lastPaymentFailureKey: null,
    ownerId: FIXTURE_OWNER_ID,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}

/** Minimal in-memory fake so SubscriptionService's business rules can be tested without a database. */
export class FakeSubscriptionStore {
  subscriptions: Subscription[] = [];

  async findAll(ownerId?: number): Promise<Subscription[]> {
    return ownerId === undefined ? this.subscriptions : this.subscriptions.filter((m) => m.ownerId === ownerId);
  }

  async findById(id: number, ownerId?: number): Promise<Subscription | null> {
    return (ownerId === undefined ? this.subscriptions : this.subscriptions.filter((m) => m.ownerId === ownerId)).find((m) => m.id === id) ?? null;
  }


  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: Subscription[]; total: number }> {
    const rows = ownerId === undefined ? this.subscriptions : this.subscriptions.filter((m) => m.ownerId === ownerId);
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }


  async create(data: {
    payerId: number;
    productId: number;
    priceId: number;
    providerId: number;
    firstChargeId: number;
    firstPaidChargeId: number | null;
    subscriptionReference: string;
    status: string;
    currentPeriodEnd: Date | null;
    cancelAtPeriodEnd: boolean;
    canceledAt: Date | null;
    endedAt: Date | null;
    lastPaymentFailureKey: string | null;
    ownerId: number;
  }): Promise<Subscription> {
    const created = makeSubscription({ id: this.subscriptions.length + 1, ...data });
    this.subscriptions.push(created);
    return created;
  }

  async update(id: number, data: Partial<{

  }>, ownerId?: number): Promise<Subscription | null> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return null;
    const updated = makeSubscription({
      id: existing.id,

      createdAt: existing.createdAt,
    });
    this.subscriptions = this.subscriptions.map((m) => (m.id === id ? updated : m));
    return updated;
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return;
    this.subscriptions = this.subscriptions.filter((m) => m.id !== id);
  }
}
