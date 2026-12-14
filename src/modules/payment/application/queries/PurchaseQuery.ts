import { Injectable } from '@nestjs/common';
import { PurchaseStore } from '../../infrastructure/stores/PurchaseStore.js';
import type { Purchase } from '../../domain/models/Purchase.js';
import { ProductStore } from '../../infrastructure/stores/ProductStore.js';
import { PriceStore } from '../../infrastructure/stores/PriceStore.js';

/** Read model other modules get instead of the `Purchase` entity. */
export type PurchaseView = ReturnType<Purchase['toJSON']>;

/** One line of a payer's purchases page. */
export interface PurchaseListItem {
  purchaseId: number;
  /** The seller: billing (the portal, saved cards) is per seller. */
  ownerId: number;
  productName: string;
  purchasedAt: Date;
  amount: string;
  currencyCode: string;
  billingLabel: string | null;
  subscription: {
    id: number;
    status: string;
    currentPeriodEnd: Date | null;
    cancelAtPeriodEnd: boolean;
    endedAt: Date | null;
  } | null;
}

/** Read-only purchase lookups for other modules (via `public.ts`). */
@Injectable()
export class PurchaseQuery {
  constructor(
    private readonly purchaseStore: PurchaseStore,
    private readonly productStore: ProductStore,
    private readonly priceStore: PriceStore,
  ) {}

  /** The purchases a charge recorded, in the order they were made. */
  async findByChargeId(chargeId: number): Promise<PurchaseView[]> {
    const purchases = await this.purchaseStore.findByChargeId(chargeId);
    return purchases.map((p) => p.toJSON());
  }

  /** The payer's unrevoked purchases, newest first: of this owner's products, or of every seller's when `ownerId` is undefined. */
  async listForPayer(payerId: number, ownerId?: number): Promise<PurchaseListItem[]> {
    const rows = await this.purchaseStore.findListForPayer(payerId, ownerId);
    if (rows.length === 0) return [];
    const [products, prices] = await Promise.all([
      this.productStore.findByIds([...new Set(rows.map((r) => r.productId))], ownerId),
      this.priceStore.findByIdsIncludingDeleted([...new Set(rows.map((r) => r.priceId))]),
    ]);
    const names = new Map(products.map((p) => [p.id, p.name]));
    const priceById = new Map(prices.map((p) => [p.id, p]));
    return rows.map((r) => {
      const price = priceById.get(r.priceId);
      return {
        purchaseId: r.purchaseId,
        ownerId: r.ownerId,
        productName: names.get(r.productId) ?? `#${r.productId}`,
        purchasedAt: r.purchasedAt,
        amount: r.amount ?? price?.currentPrice.toString() ?? '',
        currencyCode: price?.currencyCode ?? '',
        billingLabel: price?.billingLabel() ?? null,
        subscription: r.subscription,
      };
    });
  }

  /** The ids of the owner's products the payer has bought. */
  async ownedProductIds(payerId: number, ownerId: number): Promise<Set<number>> {
    return new Set(await this.purchaseStore.findProductIdsByPayer(payerId, ownerId));
  }

}
