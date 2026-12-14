import { Injectable, NotFoundException } from '@nestjs/common';
import { ChargeStore } from '../../infrastructure/stores/ChargeStore';
import { ChargeItemStore } from '../../infrastructure/stores/ChargeItemStore';
import { Charge } from '../../domain/models/Charge';
import { ChargeItem } from '../../domain/models/ChargeItem';

export interface CreateChargeDto {
  ownerId: number;
}

export interface UpdateChargeDto {

}

export interface RecordChargeInput {
  contextType: string;
  contextId: number;
  metadata?: string;
  payerId: number;
  priceId: number;
  providerId: number;
  amount: string;
  currencyCode: string;
  ownerId: number;
  /** `checkout` (default), `off_session` or `renewal`. */
  kind?: string;
  providerReference?: string | null;
  /** Set on a subscription's renewal charge. */
  subscriptionId?: number | null;
}

/** One line of a new charge; `position` 0 is the main item. */
export interface RecordChargeItemInput {
  priceId: number;
  productId: number;
  amount: string;
  position: number;
}

@Injectable()
export class ChargeService {
  constructor(
    private readonly chargeStore: ChargeStore,
    private readonly chargeItemStore: ChargeItemStore,
  ) {}

  async findById(id: number, ownerId?: number): Promise<Charge> {
    const charge = await this.chargeStore.findById(id, ownerId);
    if (!charge) throw new NotFoundException(`Charge #${id} not found`);
    return charge;
  }

  /** A context's pending charges, oldest first. */
  async findPendingByContext(contextType: string, contextId: number): Promise<Charge[]> {
    return this.chargeStore.findPendingByContext(contextType, contextId);
  }

  async findByProviderReference(providerReference: string): Promise<Charge | null> {
    return this.chargeStore.findByProviderReference(providerReference);
  }

  async findByPaymentReference(paymentReference: string): Promise<Charge | null> {
    return this.chargeStore.findByPaymentReference(paymentReference);
  }

  async listFiltered(
    filter: { status?: string; refunded?: boolean; payerIds?: number[]; from?: Date; to?: Date },
    offset: number,
    limit: number,
    ownerId?: number,
  ): Promise<{ rows: Charge[]; total: number }> {
    return this.chargeStore.findFiltered(filter, offset, limit, ownerId);
  }

  /** The renewal charges of a subscription, newest first. */
  async renewalsOf(subscriptionId: number, ownerId?: number): Promise<Charge[]> {
    return this.chargeStore.findRenewalsBySubscriptionId(subscriptionId, ownerId);
  }

  /** The items of a charge, in position order. */
  async itemsOf(chargeId: number): Promise<ChargeItem[]> {
    return this.chargeItemStore.findByChargeId(chargeId);
  }

  /** The items of several charges, ordered by charge, then position. */
  async itemsOfCharges(chargeIds: number[]): Promise<ChargeItem[]> {
    return this.chargeItemStore.findByChargeIds(chargeIds);
  }

  /** Stores a pending charge together with its items, in one transaction. */
  async record(input: RecordChargeInput, items: RecordChargeItemInput[]): Promise<Charge> {
    return this.chargeStore.createWithItems({
      contextType: input.contextType,
      contextId: input.contextId,
      metadata: input.metadata ?? '{}',
      payerId: input.payerId,
      priceId: input.priceId,
      providerId: input.providerId,
      amount: input.amount,
      currencyCode: input.currencyCode,
      status: 'pending',
      kind: input.kind ?? 'checkout',
      providerReference: input.providerReference ?? null,
      paidAt: null,
      subscriptionId: input.subscriptionId ?? null,
      ownerId: input.ownerId,
    }, items.map((item) => ({
      priceId: item.priceId,
      productId: item.productId,
      amount: item.amount,
      position: item.position,
    })));
  }

  async applyStatus(
    id: number,
    status: string,
    extras: { providerReference?: string | null; paidAt?: Date | null } = {},
  ): Promise<Charge> {
    const existing = await this.findById(id);
    const updated = existing.withStatus(status, extras);
    const saved = await this.chargeStore.update(id, {
      status: updated.status.toString(),
      providerReference: updated.providerReference,
      paidAt: updated.paidAt,
    });
    if (!saved) throw new NotFoundException(`Charge #${id} not found after update`);
    return saved;
  }

  /**
   * Moves the charge from `from` to `to`, only if it still has `from`. Returns the saved charge for
   * the one caller that made the move, `null` for any other (a replay or a concurrent notification).
   */
  async transitionStatus(
    id: number,
    from: string,
    to: string,
    extras: { providerReference?: string | null; paymentReference?: string | null; paidAt?: Date | null } = {},
  ): Promise<Charge | null> {
    const existing = await this.findById(id);
    const updated = existing.withStatus(to, extras);
    const moved = await this.chargeStore.transitionStatus(id, from, {
      status: updated.status.toString(),
      providerReference: updated.providerReference,
      paymentReference: updated.paymentReference,
      paidAt: updated.paidAt,
    });
    return moved ? this.findById(id) : null;
  }

  async setProviderReference(id: number, providerReference: string): Promise<Charge> {
    const existing = await this.findById(id);
    const saved = await this.chargeStore.update(id, {
      providerReference,
    });
    if (!saved) throw new NotFoundException(`Charge #${id} not found after update`);
    return saved;
  }

  async setPaymentReference(id: number, paymentReference: string): Promise<Charge> {
    const saved = await this.chargeStore.update(id, { paymentReference });
    if (!saved) throw new NotFoundException(`Charge #${id} not found after update`);
    return saved;
  }

  async setRefundState(id: number, refundState: 'none' | 'partial' | 'full'): Promise<Charge> {
    const saved = await this.chargeStore.update(id, { refundState });
    if (!saved) throw new NotFoundException(`Charge #${id} not found after update`);
    return saved;
  }
}
