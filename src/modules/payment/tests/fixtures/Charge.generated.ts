import { Charge } from '../../domain/models/Charge';

export const FIXTURE_OWNER_ID = 42;

export function makeCharge(overrides: Partial<{
  id: number;
  contextType: string;
  contextId: number;
  metadata: string;
  payerId: number;
  priceId: number;
  providerId: number;
  amount: string;
  currencyCode: string;
  status: string;
  kind: string;
  providerReference: string | null;
  paymentReference: string | null;
  refundState: string;
  paidAt: Date | null;
  subscriptionId: number | null;
  ownerId: number;
  createdAt: Date;
  updatedAt: Date;
}> = {}): Charge {
  return new Charge({
    id: 1,
    contextType: 'order',
    contextId: 1,
    metadata: '{}',
    payerId: 1,
    priceId: 1,
    providerId: 1,
    amount: '9.99',
    currencyCode: 'USD',
    status: 'pending',
    kind: 'checkout',
    providerReference: null,
    paymentReference: null,
    refundState: 'none',
    paidAt: null,
    subscriptionId: null,
    ownerId: FIXTURE_OWNER_ID,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}

/** Minimal in-memory fake so ChargeService's business rules can be tested without a database. */
export class FakeChargeStore {
  charges: Charge[] = [];

  async findAll(ownerId?: number): Promise<Charge[]> {
    return ownerId === undefined ? this.charges : this.charges.filter((m) => m.ownerId === ownerId);
  }

  async findById(id: number, ownerId?: number): Promise<Charge | null> {
    return (ownerId === undefined ? this.charges : this.charges.filter((m) => m.ownerId === ownerId)).find((m) => m.id === id) ?? null;
  }


  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: Charge[]; total: number }> {
    const rows = ownerId === undefined ? this.charges : this.charges.filter((m) => m.ownerId === ownerId);
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }


  async findPendingByContextAndPrice(contextType: string, contextId: number, priceId: number): Promise<Charge | null> {
    return this.charges.find((m) => m.contextType === contextType && m.contextId === contextId && m.priceId === priceId && m.status.isPending()) ?? null;
  }

  async findByProviderReference(providerReference: string): Promise<Charge | null> {
    return this.charges.find((m) => m.providerReference === providerReference) ?? null;
  }

  async create(data: {
    contextType: string;
    contextId: number;
    metadata: string;
    payerId: number;
    priceId: number;
    providerId: number;
    amount: string;
    currencyCode: string;
    status: string;
    kind?: string;
    providerReference: string | null;
    paymentReference?: string | null;
    refundState?: string;
    paidAt: Date | null;
    subscriptionId?: number | null;
    ownerId: number;
  }): Promise<Charge> {
    const created = makeCharge({ id: this.charges.length + 1, ...data });
    this.charges.push(created);
    return created;
  }

  async update(id: number, data: Partial<{
    status: string;
    providerReference: string | null;
    paymentReference: string | null;
    refundState: string;
    paidAt: Date | null;
  }>, ownerId?: number): Promise<Charge | null> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return null;
    const updated = makeCharge({
      id: existing.id,
      contextType: existing.contextType,
      contextId: existing.contextId,
      metadata: existing.metadata.toString(),
      payerId: existing.payerId,
      priceId: existing.priceId,
      providerId: existing.providerId,
      amount: existing.amount.toString(),
      currencyCode: existing.currencyCode,
      status: data.status ?? existing.status.toString(),
      kind: existing.kind,
      providerReference: data.providerReference !== undefined ? data.providerReference : existing.providerReference,
      paymentReference: data.paymentReference !== undefined ? data.paymentReference : existing.paymentReference,
      refundState: data.refundState ?? existing.refundState,
      paidAt: data.paidAt !== undefined ? data.paidAt : existing.paidAt,
      subscriptionId: existing.subscriptionId,
      ownerId: existing.ownerId,
      createdAt: existing.createdAt,
    });
    this.charges = this.charges.map((m) => (m.id === id ? updated : m));
    return updated;
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return;
    this.charges = this.charges.filter((m) => m.id !== id);
  }
}
