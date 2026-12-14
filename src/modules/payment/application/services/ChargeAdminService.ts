import { BadRequestException, Injectable } from '@nestjs/common';
import { ChargeService } from './ChargeService';
import { ChargeEventService } from './ChargeEventService';
import { ProductService } from './ProductService';
import { PriceStore } from '../../infrastructure/stores/PriceStore';
import { ChargeRefundStore } from '../../infrastructure/stores/ChargeRefundStore';
import { UserQuery } from '../../../auth/public';
import type { Charge } from '../../domain/models/Charge';

export const CHARGE_STATUS_FILTERS = ['pending', 'paid', 'failed', 'canceled', 'refunded'] as const;

export interface ChargeListFilters {
  status?: string;
  email?: string;
  from?: string;
  to?: string;
  page?: number;
}

export interface ChargeListRow {
  id: number;
  createdAt: Date;
  email: string | null;
  products: string;
  amount: string;
  currencyCode: string;
  status: string;
  refundState: string;
  kind: string;
  paidAt: Date | null;
}

export interface ChargeListResult {
  rows: ChargeListRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ChargeDetailItem {
  id: number;
  productName: string;
  priceLabel: string;
  amount: string;
  refundedAt: Date | null;
  canRefund: boolean;
}

function parseDay(value: string | undefined, endOfDay: boolean, field: string): Date | undefined {
  const text = (value ?? '').trim();
  if (!text) return undefined;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(text);
  const date = new Date(day ? `${text}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z` : text);
  if (Number.isNaN(date.getTime())) throw new BadRequestException(`Invalid ${field} date`);
  return date;
}

/** Read side of the Charges pages: the filtered list and the detail, with emails from `auth`. */
@Injectable()
export class ChargeAdminService {
  static readonly PAGE_SIZE = 20;

  constructor(
    private readonly chargeService: ChargeService,
    private readonly chargeEventService: ChargeEventService,
    private readonly chargeRefundStore: ChargeRefundStore,
    private readonly productService: ProductService,
    private readonly priceStore: PriceStore,
    private readonly userQuery: UserQuery,
  ) {}

  async list(filters: ChargeListFilters, ownerId?: number): Promise<ChargeListResult> {
    const status = (filters.status ?? '').trim();
    if (status && !(CHARGE_STATUS_FILTERS as readonly string[]).includes(status)) {
      throw new BadRequestException(`Unknown status "${status}"`);
    }
    const email = (filters.email ?? '').trim();
    const from = parseDay(filters.from, false, 'from');
    const to = parseDay(filters.to, true, 'to');
    const page = Math.max(1, Math.trunc(filters.page ?? 1) || 1);

    const payerIds = email
      ? (await this.userQuery.summaries({ email })).map((p) => p.id)
      : undefined;
    const { rows, total } = await this.chargeService.listFiltered(
      {
        status: status && status !== 'refunded' ? status : undefined,
        refunded: status === 'refunded' ? true : undefined,
        payerIds,
        from,
        to,
      },
      (page - 1) * ChargeAdminService.PAGE_SIZE,
      ChargeAdminService.PAGE_SIZE,
      ownerId,
    );

    const items = await this.chargeService.itemsOfCharges(rows.map((c) => c.id));
    const productNames = await this.productNames(items.map((i) => i.productId));
    const emails = await this.emailsOf(rows);
    return {
      rows: rows.map((c) => ({
        id: c.id,
        createdAt: c.createdAt,
        email: emails.get(c.payerId) ?? null,
        products: items.filter((i) => i.chargeId === c.id).map((i) => productNames.get(i.productId) ?? `#${i.productId}`).join(', '),
        amount: c.amount.toString(),
        currencyCode: c.currencyCode,
        status: c.status.toString(),
        refundState: c.refundState,
        kind: c.kind,
        paidAt: c.paidAt,
      })),
      page,
      pageSize: ChargeAdminService.PAGE_SIZE,
      total,
      totalPages: Math.max(1, Math.ceil(total / ChargeAdminService.PAGE_SIZE)),
    };
  }

  async detail(id: number, ownerId?: number) {
    const charge = await this.chargeService.findById(id, ownerId);
    const items = await this.chargeService.itemsOf(charge.id);
    const productNames = await this.productNames(items.map((i) => i.productId));
    const prices = await this.priceStore.findByIdsIncludingDeleted([...new Set(items.map((i) => i.priceId))]);
    const priceLabels = new Map(prices.map((p) => [p.id, p.displayLabel()]));
    const emails = await this.emailsOf([charge]);
    const paid = charge.status.toString() === 'paid';
    const rows: ChargeDetailItem[] = items.map((i) => ({
      id: i.id,
      productName: productNames.get(i.productId) ?? `#${i.productId}`,
      priceLabel: priceLabels.get(i.priceId) ?? `#${i.priceId}`,
      amount: i.amount.toString(),
      refundedAt: i.refundedAt,
      canRefund: paid && i.refundedAt === null && i.amount.toCents() > 0,
    }));
    const refunds = (await this.chargeRefundStore.findByChargeId(charge.id)).map((r) => r.toJSON());
    const events = (await this.chargeEventService.listByChargeId(charge.id)).map((e) => e.toJSON());
    return {
      charge: charge.toJSON(),
      email: emails.get(charge.payerId) ?? null,
      items: rows,
      refunds,
      events,
      canRefundAll: rows.some((i) => i.canRefund),
    };
  }

  private async productNames(productIds: number[]): Promise<Map<number, string>> {
    const ids = [...new Set(productIds)];
    if (ids.length === 0) return new Map();
    return new Map((await this.productService.findByIds(ids)).map((p) => [p.id, p.name]));
  }

  private async emailsOf(charges: Charge[]): Promise<Map<number, string | null>> {
    const ids = [...new Set(charges.map((c) => c.payerId))];
    if (ids.length === 0) return new Map();
    return new Map((await this.userQuery.summaries({ ids })).map((p) => [p.id, p.email]));
  }
}
