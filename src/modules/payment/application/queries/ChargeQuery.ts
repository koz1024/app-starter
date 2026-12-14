import { Injectable } from '@nestjs/common';
import { ChargeStore } from '../../infrastructure/stores/ChargeStore.js';
import { PriceStore } from '../../infrastructure/stores/PriceStore.js';
import { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore.js';
import { effectiveChargeStatus, storedCriteriaFor } from '../../domain/services/effectiveChargeStatus.js';
import { CHARGE_STATUSES, type ChargeStatusName } from '../../domain/valueObjects/ChargeStatus.js';
import type { Charge } from '../../domain/models/Charge.js';
import type { ChargeContext } from '../services/CheckoutService.js';

export const CHARGES_PAGE_SIZE = 10;

/** What the admin payer screen shows of a charge. */
export interface ChargeView {
  id: number;
  createdAt: Date;
  /** The price as `PriceView.label` reads; `Price #id` when the price is gone. */
  priceLabel: string;
  amount: string;
  currencyCode: string;
  status: string;
  paidAt: Date | null;
  providerReference: string | null;
}

/** Per payer: when they last started a checkout and how many of their charges are paid. */
export interface ChargeActivity {
  payerId: number;
  lastChargeAt: Date | null;
  paid: number;
}

/** A half-open time window [from, to). */
export interface ChargeWindow { from: Date; to: Date }

/** One charge as the payments report reads it. Context and metadata stay uninterpreted. */
export interface ChargeReportRow {
  id: number;
  contextType: string;
  contextId: number;
  metadata: unknown;
  payerId: number;
  amount: string;
  currencyCode: string;
  effectiveStatus: ChargeStatusName;
  createdAt: Date;
  paidAt: Date | null;
}

function toReportRow(charge: Charge, everFailed: boolean): ChargeReportRow {
  return {
    id: charge.id,
    contextType: charge.contextType,
    contextId: charge.contextId,
    metadata: charge.metadata.toJSON(),
    payerId: charge.payerId,
    amount: charge.amount.toString(),
    currencyCode: charge.currencyCode,
    effectiveStatus: effectiveChargeStatus(charge.status.toString(), everFailed),
    createdAt: charge.createdAt,
    paidAt: charge.paidAt,
  };
}

/** Read-only charge lookups for other modules (via `public.ts`). */
@Injectable()
export class ChargeQuery {
  constructor(
    private readonly chargeStore: ChargeStore,
    private readonly priceStore: PriceStore,
    private readonly chargeItemStore: ChargeItemStore,
  ) {}

  /** One row per payer with a charge of the viewer's (`ownerId`; `undefined` is an admin, who sees all). */
  activity(ownerId?: number): Promise<ChargeActivity[]> {
    return this.chargeStore.activityByPayer(ownerId);
  }

  hasPayer(payerId: number, ownerId?: number): Promise<boolean> {
    return this.chargeStore.existsForPayer(payerId, ownerId);
  }

  /** The payer's charges (the viewer's own, unless admin), newest first. */
  async listForPayer(payerId: number, ownerId: number | undefined, page: number): Promise<{ items: ChargeView[]; total: number }> {
    const safePage = Math.max(1, Math.floor(page) || 1);
    const { rows, total } = await this.chargeStore.findByPayerPaginated(
      payerId, (safePage - 1) * CHARGES_PAGE_SIZE, CHARGES_PAGE_SIZE, ownerId,
    );
    const prices = await this.priceStore.findByIdsIncludingDeleted([...new Set(rows.map((c) => c.priceId))]);
    const labelById = new Map(prices.map((p) => [p.id, p.displayLabel()]));
    return {
      total,
      items: rows.map((c) => ({
        id: c.id,
        createdAt: c.createdAt,
        priceLabel: labelById.get(c.priceId) ?? `Price #${c.priceId}`,
        amount: c.amount.toString(),
        currencyCode: c.currencyCode,
        status: c.status.toString(),
        paidAt: c.paidAt,
        providerReference: c.providerReference,
      })),
    };
  }

  /**
   * Whether any checkout was started for a context (any charge, whatever its status) and whether
   * any of them was paid. A superseded pending charge counts as started, not as unpaid-and-gone.
   */
  async contextState(contextType: string, contextId: number): Promise<{ started: boolean; paid: boolean }> {
    const found = await this.chargeStore.findByContext(contextType, contextId);
    return { started: found.length > 0, paid: found.some((c) => c.status.isPaid()) };
  }

  /**
   * When the customer's still-pending checkout for this price began: the oldest pending charge of
   * the context with an item of that price (null when there is none). The price may be the main
   * item or an add-on.
   */
  async findPendingStartedAt(context: ChargeContext, priceId: number): Promise<Date | null> {
    const pending = await this.chargeStore.findPendingByContext(context.type, context.id);
    if (pending.length === 0) return null;
    const items = await this.chargeItemStore.findByChargeIds(pending.map((c) => c.id));
    const withPrice = new Set(items.filter((i) => i.priceId === priceId).map((i) => i.chargeId));
    return pending.find((c) => withPrice.has(c.id))?.createdAt ?? null;
  }

  /** Charges paid in the window (by `paidAt`); the viewer's own unless `ownerId` is undefined (admin). */
  async paidIn(window: ChargeWindow, ownerId?: number): Promise<ChargeReportRow[]> {
    const found = await this.chargeStore.findPaidBetween(window.from, window.to, ownerId);
    return found.map((c) => toReportRow(c, false));
  }

  /** Charges created in the window, counted under their effective status; all four keys are present. */
  async effectiveStatusCountsCreatedIn(window: ChargeWindow, ownerId?: number): Promise<Record<ChargeStatusName, number>> {
    const groups = await this.chargeStore.countByStatusCreatedBetween(window.from, window.to, ownerId);
    const counts = Object.fromEntries(CHARGE_STATUSES.map((s) => [s, 0])) as Record<ChargeStatusName, number>;
    for (const g of groups) counts[effectiveChargeStatus(g.status, g.everFailed)] += g.count;
    return counts;
  }

  /** Charges created in the window, newest first, optionally only those with this effective status. */
  async listCreatedIn(
    window: ChargeWindow,
    effectiveStatus: ChargeStatusName | undefined,
    offset: number,
    limit: number,
    ownerId?: number,
  ): Promise<{ rows: ChargeReportRow[]; total: number }> {
    const { rows, total } = await this.chargeStore.findEffectiveFiltered(
      {
        statusCriteria: effectiveStatus ? storedCriteriaFor(effectiveStatus) : undefined,
        from: window.from,
        to: window.to,
      },
      offset, limit, ownerId,
    );
    return { total, rows: rows.map((r) => toReportRow(r.charge, r.everFailed)) };
  }
}
