import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { AppDb } from '../../../../shared/persistence/db';
import { isDuplicateKeyError } from '../../../../shared/persistence/isDuplicateKeyError';
import { purchases, type NewPurchaseRow } from '../schemas/purchases';
import { subscriptions } from '../schemas/subscriptions';
import { charge_items } from '../schemas/charge_items';
import { Purchase } from '../../domain/models/Purchase';

/** One row of a payer's purchase list: the purchase, the amount its charge item paid, and its subscription if any. */
export interface PurchaseListRow {
  ownerId: number;
  purchaseId: number;
  productId: number;
  priceId: number;
  purchasedAt: Date;
  amount: string | null;
  subscription: {
    id: number;
    status: string;
    currentPeriodEnd: Date | null;
    cancelAtPeriodEnd: boolean;
    endedAt: Date | null;
  } | null;
}

@Injectable()
export class PurchaseStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  /** Records a purchase; a second insert of the same `purchaseKey` (a webhook replay, a retry) changes nothing. */
  async insertIgnore(row: NewPurchaseRow): Promise<void> {
    try {
      await this.db.insert(purchases).values(row);
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }
  }

  async findByChargeId(chargeId: number): Promise<Purchase[]> {
    const rows = await this.db.select().from(purchases)
      .where(and(eq(purchases.chargeId, chargeId), isNull(purchases.deletedAt)))
      .orderBy(purchases.id);
    return rows.map((r) => this.toModel(r));
  }

  /** A payer's non-deleted purchases among this owner's, newest first, joined to the charge item (amount) and the subscription. */
  /** The payer's unrevoked purchases, newest first: of one seller's products, or of everyone's when `ownerId` is undefined. */
  async findListForPayer(payerId: number, ownerId?: number): Promise<PurchaseListRow[]> {
    const rows = await this.db.select({
      purchaseId: purchases.id,
      ownerId: purchases.ownerId,
      productId: purchases.productId,
      priceId: purchases.priceId,
      purchasedAt: purchases.createdAt,
      amount: charge_items.amount,
      subscriptionId: subscriptions.id,
      status: subscriptions.status,
      currentPeriodEnd: subscriptions.currentPeriodEnd,
      cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
      endedAt: subscriptions.endedAt,
    }).from(purchases)
      .leftJoin(charge_items, and(eq(charge_items.chargeId, purchases.chargeId), eq(charge_items.productId, purchases.productId)))
      .leftJoin(subscriptions, eq(purchases.subscriptionId, subscriptions.id))
      .where(and(
        eq(purchases.payerId, payerId),
        ownerId === undefined ? undefined : eq(purchases.ownerId, ownerId),
        isNull(purchases.deletedAt),
      ))
      .orderBy(desc(purchases.createdAt), desc(purchases.id));
    return rows.map((r) => ({
      purchaseId: r.purchaseId,
      ownerId: r.ownerId,
      productId: r.productId,
      priceId: r.priceId,
      purchasedAt: r.purchasedAt,
      amount: r.amount,
      subscription: r.subscriptionId === null || r.status === null ? null : {
        id: r.subscriptionId,
        status: r.status,
        currentPeriodEnd: r.currentPeriodEnd,
        cancelAtPeriodEnd: r.cancelAtPeriodEnd ?? false,
        endedAt: r.endedAt,
      },
    }));
  }

  /**
   * The products a payer holds, among this owner's: a non-deleted purchase made outside a
   * subscription, or one whose subscription is trialing, active or past due.
   */
  async findProductIdsByPayer(payerId: number, ownerId: number): Promise<number[]> {
    const rows = await this.db.selectDistinct({ productId: purchases.productId }).from(purchases)
      .leftJoin(subscriptions, eq(purchases.subscriptionId, subscriptions.id))
      .where(and(
        eq(purchases.payerId, payerId),
        eq(purchases.ownerId, ownerId),
        isNull(purchases.deletedAt),
        or(isNull(purchases.subscriptionId), inArray(subscriptions.status, ['trialing', 'active', 'past_due'])),
      ));
    return rows.map((r) => r.productId);
  }

  /** Soft-deletes the charge's purchases of these products (a refund). A product bought again later keeps its own purchase. */
  async revoke(chargeId: number, productIds: number[]): Promise<void> {
    if (productIds.length === 0) return;
    await this.db.update(purchases).set({ deletedAt: new Date() })
      .where(and(
        eq(purchases.chargeId, chargeId),
        inArray(purchases.productId, productIds),
        isNull(purchases.deletedAt),
        // A refund never ends a subscription: access follows its status.
        isNull(purchases.subscriptionId),
      ));
  }

  /** Ties the purchase of this product on the charge to the subscription it started. */
  async linkSubscription(chargeId: number, productId: number, subscriptionId: number): Promise<void> {
    await this.db.update(purchases).set({ subscriptionId })
      .where(and(eq(purchases.chargeId, chargeId), eq(purchases.productId, productId)));
  }

  private toModel(row: typeof purchases.$inferSelect): Purchase {
    return new Purchase({
      id: row.id,
      payerId: row.payerId,
      productId: row.productId,
      chargeId: row.chargeId,
      priceId: row.priceId,
      purchaseKey: row.purchaseKey,
      subscriptionId: row.subscriptionId,
      ownerId: row.ownerId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
