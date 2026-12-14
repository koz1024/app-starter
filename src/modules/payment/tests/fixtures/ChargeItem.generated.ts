import { ChargeItem } from '../../domain/models/ChargeItem';

export const FIXTURE_OWNER_ID = 42;

export function makeChargeItem(overrides: Partial<{
  id: number;
  chargeId: number;
  priceId: number;
  productId: number;
  amount: string;
  position: number;
  refundedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}> = {}): ChargeItem {
  return new ChargeItem({
    id: 1,
    chargeId: 1,
    priceId: 1,
    productId: 1,
    amount: 'sample-amount',
    position: 0,
    refundedAt: null,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}

/** Minimal in-memory fake so ChargeItemService's business rules can be tested without a database. */
export class FakeChargeItemStore {
  chargeItems: ChargeItem[] = [];

  async findAll(): Promise<ChargeItem[]> {
    return this.chargeItems;
  }

  async findById(id: number): Promise<ChargeItem | null> {
    return (this.chargeItems).find((m) => m.id === id) ?? null;
  }


  async findPaginated(offset: number, limit: number): Promise<{ rows: ChargeItem[]; total: number }> {
    const rows = this.chargeItems;
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }


  async create(data: {
    chargeId: number;
    priceId: number;
    productId: number;
    amount: string;
    position: number;
    refundedAt: Date | null;
  }): Promise<ChargeItem> {
    const created = makeChargeItem({ id: this.chargeItems.length + 1, ...data });
    this.chargeItems.push(created);
    return created;
  }

  async update(id: number, data: Partial<{

  }>): Promise<ChargeItem | null> {
    const existing = await this.findById(id);
    if (!existing) return null;
    const updated = makeChargeItem({
      id: existing.id,

      createdAt: existing.createdAt,
    });
    this.chargeItems = this.chargeItems.map((m) => (m.id === id ? updated : m));
    return updated;
  }

  async softDelete(id: number): Promise<void> {
    const existing = await this.findById(id);
    if (!existing) return;
    this.chargeItems = this.chargeItems.filter((m) => m.id !== id);
  }
}
