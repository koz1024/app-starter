import { Price } from '../../domain/models/Price';

export const FIXTURE_OWNER_ID = 42;

export function makePrice(overrides: Partial<{
  id: number;
  productId: number;
  providerId: number;
  oldPrice: string | null;
  pricingType: string;
  currentPrice: string;
  expiresAt: Date | null;
  countdownSeconds: number | null;
  regularPrice: string;
  currencyCode: string;
  currencySymbol: string;
  billingInterval: string | null;
  billingIntervalCount: number | null;
  trialDays: number | null;
  ownerId: number;
  createdAt: Date;
  updatedAt: Date;
}> = {}): Price {
  return new Price({
    id: 1,
    productId: 1,
    providerId: 1,
    oldPrice: null,
    pricingType: 'REGULAR',
    currentPrice: '9.99',
    expiresAt: null,
    countdownSeconds: null,
    regularPrice: '19.99',
    currencyCode: 'USD',
    currencySymbol: '$',
    billingInterval: null,
    billingIntervalCount: null,
    trialDays: null,
    ownerId: FIXTURE_OWNER_ID,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}

/** Minimal in-memory fake so PriceService's business rules can be tested without a database. */
export class FakePriceStore {
  prices: Price[] = [];

  async findAll(ownerId?: number): Promise<Price[]> {
    return ownerId === undefined ? this.prices : this.prices.filter((m) => m.ownerId === ownerId);
  }

  async findById(id: number, ownerId?: number): Promise<Price | null> {
    return (ownerId === undefined ? this.prices : this.prices.filter((m) => m.ownerId === ownerId)).find((m) => m.id === id) ?? null;
  }


  async findByIds(ids: number[], ownerId?: number): Promise<Price[]> {
    const set = new Set(ids);
    return (ownerId === undefined ? this.prices : this.prices.filter((m) => m.ownerId === ownerId))
      .filter((m) => set.has(m.id));
  }

  async searchByCurrencyCode(query: string, _limit?: number, ownerId?: number): Promise<Price[]> {
    return (ownerId === undefined ? this.prices : this.prices.filter((m) => m.ownerId === ownerId))
      .filter((m) => m.currencyCode.includes(query));
  }

  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: Price[]; total: number }> {
    const rows = ownerId === undefined ? this.prices : this.prices.filter((m) => m.ownerId === ownerId);
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }


  async create(data: {
    productId: number;
    providerId: number;
      oldPrice: string | null;
    pricingType: string;
    currentPrice: string;
    expiresAt: Date | null;
    countdownSeconds: number | null;
    regularPrice: string;
    currencyCode: string;
    currencySymbol: string;
    billingInterval?: string | null;
    billingIntervalCount?: number | null;
    trialDays?: number | null;
      ownerId: number;
  }): Promise<Price> {
    const created = makePrice({ id: this.prices.length + 1, ...data });
    this.prices.push(created);
    return created;
  }

  async update(id: number, data: Partial<{
    productId: number;
    providerId: number;
      oldPrice: string | null;
    pricingType: string;
    currentPrice: string;
    expiresAt: Date | null;
    countdownSeconds: number | null;
    regularPrice: string;
    currencyCode: string;
    currencySymbol: string;
    billingInterval: string | null;
    billingIntervalCount: number | null;
    trialDays: number | null;
    }>, ownerId?: number): Promise<Price | null> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return null;
    const updated = makePrice({
      id: existing.id,
      productId: data.productId ?? existing.productId,
      providerId: data.providerId ?? existing.providerId,
      oldPrice: data.oldPrice !== undefined ? data.oldPrice : (existing.oldPrice ? existing.oldPrice.toString() : null),
      pricingType: data.pricingType ?? existing.pricingType.toString(),
      currentPrice: data.currentPrice ?? existing.currentPrice.toString(),
      expiresAt: data.expiresAt ?? existing.expiresAt,
      countdownSeconds: data.countdownSeconds ?? existing.countdownSeconds,
      regularPrice: data.regularPrice ?? existing.regularPrice.toString(),
      currencyCode: data.currencyCode ?? existing.currencyCode,
      currencySymbol: data.currencySymbol ?? existing.currencySymbol,
      billingInterval: data.billingInterval !== undefined ? data.billingInterval : existing.billingInterval,
      billingIntervalCount: data.billingIntervalCount !== undefined ? data.billingIntervalCount : existing.billingIntervalCount,
      trialDays: data.trialDays !== undefined ? data.trialDays : existing.trialDays,
      createdAt: existing.createdAt,
    });
    this.prices = this.prices.map((m) => (m.id === id ? updated : m));
    return updated;
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return;
    this.prices = this.prices.filter((m) => m.id !== id);
  }
}
