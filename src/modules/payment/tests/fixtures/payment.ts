// Hand-owned helpers for the payment tests: the generated fakes know only the basic queries, so the
// stores' own ones are added here.
import { Product } from '../../domain/models/Product';
import { ChargeItem } from '../../domain/models/ChargeItem';
import { Purchase } from '../../domain/models/Purchase';
import type { Charge } from '../../domain/models/Charge';
import type { Subscription } from '../../domain/models/Subscription';
import type { PurchaseListRow } from '../../infrastructure/stores/PurchaseStore';
import type { ChargeRefund } from '../../domain/models/ChargeRefund';
import type { ChargeEvent } from '../../domain/models/ChargeEvent';
import { makeChargeEvent } from './ChargeEvent.generated';
import { makeChargeRefund as makeRefund } from './ChargeRefund.generated';
import { FakeProductStore as GeneratedFakeProductStore, FIXTURE_OWNER_ID } from './Product.generated';
import { FakePriceStore as GeneratedFakePriceStore } from './Price.generated';
import { FakeChargeStore as GeneratedFakeChargeStore } from './Charge.generated';

export { FIXTURE_OWNER_ID };

export function product(overrides: Partial<ConstructorParameters<typeof Product>[0]> = {}): Product {
  return new Product({
    id: 1,
    key: 'pro',
    name: 'Pro plan',
    description: null,
    ownerKey: '42:pro',
    ownerId: FIXTURE_OWNER_ID,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}

export function chargeItem(overrides: Partial<ConstructorParameters<typeof ChargeItem>[0]> = {}): ChargeItem {
  return new ChargeItem({
    id: 1,
    chargeId: 1,
    priceId: 1,
    productId: 1,
    amount: '9.99',
    position: 0,
    refundedAt: null,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}

/** The generated fake, plus the lookups `ProductStore` has by hand. */
export class FakeProductStore extends GeneratedFakeProductStore {
  async findByIds(ids: number[], ownerId?: number): Promise<Product[]> {
    return this.products.filter((p) => ids.includes(p.id) && (ownerId === undefined || p.ownerId === ownerId));
  }

  async findByOwnerAndKey(ownerId: number, key: string): Promise<Product | null> {
    return this.products.find((p) => p.ownerId === ownerId && p.key === key) ?? null;
  }
}

/** The generated fake, plus the lookups `PriceStore` has by hand. */
export class FakePriceStore extends GeneratedFakePriceStore {
  async findByIds(ids: number[], ownerId?: number) {
    return this.prices.filter((p) => ids.includes(p.id) && (ownerId === undefined || p.ownerId === ownerId));
  }

  async searchByCurrencyCode(query: string, _limit?: number, ownerId?: number) {
    return this.prices.filter((p) => p.currencyCode.includes(query) && (ownerId === undefined || p.ownerId === ownerId));
  }

  async findByProductId(productId: number) {
    return this.prices.filter((p) => p.productId === productId);
  }

  async findByIdsIncludingDeleted(ids: number[]) {
    return this.prices.filter((p) => ids.includes(p.id));
  }

  async countByProductId(productId: number): Promise<number> {
    return this.prices.filter((p) => p.productId === productId).length;
  }
}

/** Append-only, like the real store. */
export class FakeChargeEventStore {
  events: ChargeEvent[] = [];

  async insert(data: { chargeId: number; type: string; payload: string }): Promise<ChargeEvent> {
    const created = makeChargeEvent({ id: this.events.length + 1, ...data });
    this.events.push(created);
    return created;
  }

  async listByChargeId(chargeId: number): Promise<ChargeEvent[]> {
    return this.events.filter((e) => e.chargeId === chargeId);
  }
}

export class FakeChargeItemStore {
  items: ChargeItem[] = [];

  async findByChargeId(chargeId: number): Promise<ChargeItem[]> {
    return this.items.filter((i) => i.chargeId === chargeId).sort((a, b) => a.position - b.position);
  }

  async findByChargeIds(chargeIds: number[]): Promise<ChargeItem[]> {
    return this.items
      .filter((i) => chargeIds.includes(i.chargeId))
      .sort((a, b) => a.chargeId - b.chargeId || a.position - b.position);
  }

  /** Like the real store: only items not yet refunded get the date. */
  async markRefunded(chargeId: number, itemIds: number[], at: Date = new Date()): Promise<void> {
    this.items = this.items.map((i) => (
      i.chargeId === chargeId && itemIds.includes(i.id) && i.refundedAt === null ? chargeItem({ ...i.toJSON(), refundedAt: at }) : i
    ));
  }
}

/** Honours the unique `purchaseKey` the way the table does: a repeat insert changes nothing. */
export class FakeChargeRefundStore {
  refunds: ChargeRefund[] = [];

  async create(data: {
    chargeId: number; chargeItemId: number | null; amount: string; source: string; status: string;
    providerReference: string | null; ownerId: number;
  }): Promise<ChargeRefund> {
    const created = makeRefund({ id: this.refunds.length + 1, ...data });
    this.refunds.push(created);
    return created;
  }

  async findByChargeId(chargeId: number): Promise<ChargeRefund[]> {
    return this.refunds.filter((r) => r.chargeId === chargeId);
  }

  async sumRecordedCents(chargeId: number): Promise<number> {
    return this.refunds
      .filter((r) => r.chargeId === chargeId && (r.status === 'pending' || r.status === 'succeeded'))
      .reduce((sum, r) => sum + r.amount.toCents(), 0);
  }

  async recordCumulative(
    chargeId: number,
    cumulativeCents: number,
    data: { chargeItemId: number | null; source: string; status: string; providerReference: string | null; ownerId: number },
  ): Promise<{ refund: ChargeRefund; diffCents: number } | null> {
    const diffCents = cumulativeCents - (await this.sumRecordedCents(chargeId));
    if (diffCents <= 0) return null;
    const refund = await this.create({ ...data, chargeId, amount: (diffCents / 100).toFixed(2) });
    return { refund, diffCents };
  }

  async createWithinLimit(
    chargeId: number,
    limitCents: number,
    rows: { chargeId: number; chargeItemId: number | null; amount: string; source: string; status: string; providerReference: string | null; ownerId: number }[],
  ): Promise<ChargeRefund[] | 'duplicate' | null> {
    const wanted = rows.map((r) => r.chargeItemId);
    if (this.refunds.some((r) => r.chargeId === chargeId && (r.status === 'pending' || r.status === 'succeeded')
      && r.chargeItemId !== null && wanted.includes(r.chargeItemId))) return 'duplicate';
    const total = rows.reduce((sum, r) => sum + Math.round(Number(r.amount) * 100), 0);
    if ((await this.sumRecordedCents(chargeId)) + total > limitCents) return null;
    const created: ChargeRefund[] = [];
    for (const row of rows) created.push(await this.create(row));
    return created;
  }

  async setStatus(ids: number[], status: 'succeeded' | 'failed', providerReference?: string): Promise<void> {
    this.refunds = this.refunds.map((r) => (ids.includes(r.id)
      ? makeRefund({ ...r.toJSON(), amount: r.amount.toString(), status, providerReference: providerReference ?? r.providerReference })
      : r));
  }
}

export class FakePurchaseStore {
  purchases: Purchase[] = [];
  /** How many times `insertIgnore` was called, repeats included. */
  inserts = 0;

  async insertIgnore(row: {
    payerId: number; productId: number; chargeId: number; priceId: number; purchaseKey: string; subscriptionId?: number | null; ownerId: number;
  }): Promise<void> {
    this.inserts += 1;
    if (this.purchases.some((p) => p.purchaseKey === row.purchaseKey)) return;
    this.purchases.push(new Purchase({
      id: this.purchases.length + 1,
      subscriptionId: null,
      ...row,
      createdAt: new Date('2024-01-01T00:00:00Z'),
      updatedAt: new Date('2024-01-01T00:00:00Z'),
    }));
  }

  async findByChargeId(chargeId: number): Promise<Purchase[]> {
    return this.purchases.filter((p) => p.chargeId === chargeId);
  }

  async linkSubscription(chargeId: number, productId: number, subscriptionId: number): Promise<void> {
    this.purchases = this.purchases.map((p) => (p.chargeId === chargeId && p.productId === productId ? new Purchase({ ...p, subscriptionId }) : p));
  }

  /** The real store soft-deletes; a revoked purchase simply no longer counts, so it is removed. */
  async revoke(chargeId: number, productIds: number[]): Promise<void> {
    this.purchases = this.purchases.filter((p) => !(p.chargeId === chargeId && productIds.includes(p.productId)));
  }

  /** Charge items and subscriptions the list joins to; fill them in the test. */
  items: ChargeItem[] = [];
  subscriptions: Subscription[] = [];

  /** Newest first, like the real store (ids break ties). */
  async findListForPayer(payerId: number, ownerId?: number): Promise<PurchaseListRow[]> {
    return this.purchases
      .filter((p) => p.payerId === payerId && (ownerId === undefined || p.ownerId === ownerId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id)
      .map((p) => {
        const sub = p.subscriptionId === null ? undefined : this.subscriptions.find((s) => s.id === p.subscriptionId);
        const item = this.items.find((i) => i.chargeId === p.chargeId && i.productId === p.productId);
        return {
          purchaseId: p.id,
          ownerId: p.ownerId,
          productId: p.productId,
          priceId: p.priceId,
          purchasedAt: p.createdAt,
          amount: item ? item.amount.toString() : null,
          subscription: sub
            ? { id: sub.id, status: sub.status, currentPeriodEnd: sub.currentPeriodEnd, cancelAtPeriodEnd: sub.cancelAtPeriodEnd, endedAt: sub.endedAt }
            : null,
        };
      });
  }

  async findProductIdsByPayer(payerId: number, ownerId: number): Promise<number[]> {
    return [...new Set(this.purchases
      .filter((p) => p.payerId === payerId && p.ownerId === ownerId)
      .map((p) => p.productId))];
  }
}

/** The generated fake charge store, plus the transactional insert. Items it was given are kept in `items`. */
export class FakeChargeStore extends GeneratedFakeChargeStore {
  items: ChargeItem[] = [];

  async findPendingByContextAndPrice(contextType: string, contextId: number, priceId: number): Promise<Charge | null> {
    return this.charges.find((c) => c.contextType === contextType && c.contextId === contextId && c.priceId === priceId && c.status.isPending()) ?? null;
  }

  async findByProviderReference(providerReference: string): Promise<Charge | null> {
    return this.charges.find((c) => c.providerReference === providerReference) ?? null;
  }

  /** Newest first, like the real store; `payerIds: []` matches nothing. */
  async findFiltered(
    filter: { status?: string; refunded?: boolean; payerIds?: number[]; from?: Date; to?: Date },
    offset: number,
    limit: number,
    ownerId?: number,
  ): Promise<{ rows: Charge[]; total: number }> {
    const rows = this.charges
      .filter((c) => ownerId === undefined || c.ownerId === ownerId)
      .filter((c) => !filter.status || c.status.toString() === filter.status)
      .filter((c) => !filter.refunded || c.refundState !== 'none')
      .filter((c) => !filter.payerIds || filter.payerIds.includes(c.payerId))
      .filter((c) => !filter.from || c.createdAt >= filter.from)
      .filter((c) => !filter.to || c.createdAt <= filter.to)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id);
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }

  async findRenewalsBySubscriptionId(subscriptionId: number, ownerId?: number): Promise<Charge[]> {
    return this.charges
      .filter((c) => c.subscriptionId === subscriptionId && c.kind === 'renewal' && (ownerId === undefined || c.ownerId === ownerId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id);
  }

  async findByPaymentReference(ref: string): Promise<Charge | null> {
    return this.charges.find((c) => c.paymentReference === ref) ?? null;
  }

  /** Compare-and-set like the real store. */
  async transitionStatus(
    id: number,
    from: string,
    data: { status?: string; providerReference?: string | null; paymentReference?: string | null; paidAt?: Date | null },
  ): Promise<boolean> {
    const existing = await this.findById(id);
    if (!existing || existing.status.toString() !== from) return false;
    await this.update(id, data);
    return true;
  }

  async createWithItems(
    data: Parameters<GeneratedFakeChargeStore['create']>[0],
    items: { priceId: number; productId: number; amount: string; position?: number }[],
  ): Promise<Charge> {
    const charge = await this.create(data);
    for (const item of items) {
      this.items.push(chargeItem({
        id: this.items.length + 1, chargeId: charge.id, priceId: item.priceId, productId: item.productId,
        amount: item.amount, position: item.position ?? 0,
      }));
    }
    return charge;
  }
}
