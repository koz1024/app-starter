import { ChargeRefund } from '../../domain/models/ChargeRefund';

export const FIXTURE_OWNER_ID = 42;

export function makeChargeRefund(overrides: Partial<{
  id: number;
  chargeId: number;
  chargeItemId: number | null;
  amount: string;
  source: string;
  status: string;
  providerReference: string | null;
  ownerId: number;
  createdAt: Date;
  updatedAt: Date;
}> = {}): ChargeRefund {
  return new ChargeRefund({
    id: 1,
    chargeId: 1,
    chargeItemId: null,
    amount: 'sample-amount',
    source: 'sample-source',
    status: 'pending',
    providerReference: null,
    ownerId: FIXTURE_OWNER_ID,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}

/** Minimal in-memory fake so ChargeRefundService's business rules can be tested without a database. */
export class FakeChargeRefundStore {
  chargeRefunds: ChargeRefund[] = [];

  async findAll(ownerId?: number): Promise<ChargeRefund[]> {
    return ownerId === undefined ? this.chargeRefunds : this.chargeRefunds.filter((m) => m.ownerId === ownerId);
  }

  async findById(id: number, ownerId?: number): Promise<ChargeRefund | null> {
    return (ownerId === undefined ? this.chargeRefunds : this.chargeRefunds.filter((m) => m.ownerId === ownerId)).find((m) => m.id === id) ?? null;
  }


  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: ChargeRefund[]; total: number }> {
    const rows = ownerId === undefined ? this.chargeRefunds : this.chargeRefunds.filter((m) => m.ownerId === ownerId);
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }


  async create(data: {
    chargeId: number;
    chargeItemId: number | null;
    amount: string;
    source: string;
    status: string;
    providerReference: string | null;
    ownerId: number;
  }): Promise<ChargeRefund> {
    const created = makeChargeRefund({ id: this.chargeRefunds.length + 1, ...data });
    this.chargeRefunds.push(created);
    return created;
  }

  async update(id: number, data: Partial<{

  }>, ownerId?: number): Promise<ChargeRefund | null> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return null;
    const updated = makeChargeRefund({
      id: existing.id,

      createdAt: existing.createdAt,
    });
    this.chargeRefunds = this.chargeRefunds.map((m) => (m.id === id ? updated : m));
    return updated;
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return;
    this.chargeRefunds = this.chargeRefunds.filter((m) => m.id !== id);
  }
}
