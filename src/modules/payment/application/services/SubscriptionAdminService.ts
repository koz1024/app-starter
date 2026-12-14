import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { SubscriptionStore } from '../../infrastructure/stores/SubscriptionStore';
import { ChargeService } from './ChargeService';
import { ProductService } from './ProductService';
import { UserQuery } from '../../../auth/public';
import type { Subscription } from '../../domain/models/Subscription';

export const SUBSCRIPTION_STATUS_FILTERS = [
  'incomplete', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'incomplete_expired',
] as const;

export interface SubscriptionListRow {
  id: number;
  email: string | null;
  productName: string;
  status: string;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
}

export interface SubscriptionListResult {
  rows: SubscriptionListRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Read side of the Subscriptions pages: the list filtered by status, and the detail, with emails from `auth`. */
@Injectable()
export class SubscriptionAdminService {
  static readonly PAGE_SIZE = 20;

  constructor(
    private readonly subscriptionStore: SubscriptionStore,
    private readonly chargeService: ChargeService,
    private readonly productService: ProductService,
    private readonly userQuery: UserQuery,
  ) {}

  async list(filters: { status?: string; page?: number }, ownerId?: number): Promise<SubscriptionListResult> {
    const status = (filters.status ?? '').trim();
    if (status && !(SUBSCRIPTION_STATUS_FILTERS as readonly string[]).includes(status)) {
      throw new BadRequestException(`Unknown status "${status}"`);
    }
    const page = Math.max(1, Math.trunc(filters.page ?? 1) || 1);
    const { rows, total } = await this.subscriptionStore.findFiltered(
      { status: status || undefined },
      (page - 1) * SubscriptionAdminService.PAGE_SIZE,
      SubscriptionAdminService.PAGE_SIZE,
      ownerId,
    );
    const names = await this.productNames(rows);
    const emails = await this.emailsOf(rows);
    return {
      rows: rows.map((s) => ({
        id: s.id,
        email: emails.get(s.payerId) ?? null,
        productName: names.get(s.productId) ?? `#${s.productId}`,
        status: s.status,
        currentPeriodEnd: s.currentPeriodEnd,
        cancelAtPeriodEnd: s.cancelAtPeriodEnd,
      })),
      page,
      pageSize: SubscriptionAdminService.PAGE_SIZE,
      total,
      totalPages: Math.max(1, Math.ceil(total / SubscriptionAdminService.PAGE_SIZE)),
    };
  }

  async detail(id: number, ownerId?: number) {
    const subscription = await this.subscriptionStore.findById(id, ownerId);
    if (!subscription) throw new NotFoundException(`Subscription #${id} not found`);
    const names = await this.productNames([subscription]);
    const emails = await this.emailsOf([subscription]);
    const renewals = await this.chargeService.renewalsOf(subscription.id, ownerId);
    const ended = subscription.endedAt !== null || subscription.status === 'canceled';
    return {
      subscription: subscription.toJSON(),
      email: emails.get(subscription.payerId) ?? null,
      productName: names.get(subscription.productId) ?? `#${subscription.productId}`,
      firstChargeId: subscription.firstChargeId,
      renewals: renewals.map((c) => ({
        id: c.id,
        createdAt: c.createdAt,
        amount: c.amount.toString(),
        currencyCode: c.currencyCode,
        status: c.status.toString(),
      })),
      canCancelAtPeriodEnd: !ended && !subscription.cancelAtPeriodEnd,
      canCancelNow: !ended,
    };
  }

  private async productNames(subscriptions: Subscription[]): Promise<Map<number, string>> {
    const ids = [...new Set(subscriptions.map((s) => s.productId))];
    if (ids.length === 0) return new Map();
    return new Map((await this.productService.findByIds(ids)).map((p) => [p.id, p.name]));
  }

  private async emailsOf(subscriptions: Subscription[]): Promise<Map<number, string | null>> {
    const ids = [...new Set(subscriptions.map((s) => s.payerId))];
    if (ids.length === 0) return new Map();
    return new Map((await this.userQuery.summaries({ ids })).map((p) => [p.id, p.email]));
  }
}
