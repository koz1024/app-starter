import { Purchase } from '../../domain/models/Purchase';

export const FIXTURE_OWNER_ID = 42;

export function makePurchase(overrides: Partial<{
  id: number;
  payerId: number;
  productId: number;
  chargeId: number;
  priceId: number;
  purchaseKey: string;
  subscriptionId: number | null;
  ownerId: number;
  createdAt: Date;
  updatedAt: Date;
}> = {}): Purchase {
  return new Purchase({
    id: 1,
    payerId: 1,
    productId: 1,
    chargeId: 1,
    priceId: 1,
    purchaseKey: 'sample-purchase-key',
    subscriptionId: null,
    ownerId: FIXTURE_OWNER_ID,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}

/** Minimal in-memory fake so PurchaseService's business rules can be tested without a database. */
export class FakePurchaseStore {
  purchases: Purchase[] = [];

  async findAll(ownerId?: number): Promise<Purchase[]> {
    return ownerId === undefined ? this.purchases : this.purchases.filter((m) => m.ownerId === ownerId);
  }

  async findById(id: number, ownerId?: number): Promise<Purchase | null> {
    return (ownerId === undefined ? this.purchases : this.purchases.filter((m) => m.ownerId === ownerId)).find((m) => m.id === id) ?? null;
  }


  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: Purchase[]; total: number }> {
    const rows = ownerId === undefined ? this.purchases : this.purchases.filter((m) => m.ownerId === ownerId);
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }


  async create(data: {
    payerId: number;
    productId: number;
    chargeId: number;
    priceId: number;
    purchaseKey: string;
    subscriptionId: number | null;
    ownerId: number;
  }): Promise<Purchase> {
    const created = makePurchase({ id: this.purchases.length + 1, ...data });
    this.purchases.push(created);
    return created;
  }

  async update(id: number, data: Partial<{

  }>, ownerId?: number): Promise<Purchase | null> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return null;
    const updated = makePurchase({
      id: existing.id,

      createdAt: existing.createdAt,
    });
    this.purchases = this.purchases.map((m) => (m.id === id ? updated : m));
    return updated;
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return;
    this.purchases = this.purchases.filter((m) => m.id !== id);
  }
}
