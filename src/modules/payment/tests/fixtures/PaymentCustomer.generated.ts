import { PaymentCustomer } from '../../domain/models/PaymentCustomer';

export const FIXTURE_OWNER_ID = 42;

export function makePaymentCustomer(overrides: Partial<{
  id: number;
  payerId: number;
  providerId: number;
  customerKey: string;
  customerReference: string;
  paymentMethodReference: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  ownerId: number;
  createdAt: Date;
  updatedAt: Date;
}> = {}): PaymentCustomer {
  return new PaymentCustomer({
    id: 1,
    payerId: 1,
    providerId: 1,
    customerKey: 'sample-customer-key',
    customerReference: 'sample-customer-reference',
    paymentMethodReference: null,
    cardBrand: null,
    cardLast4: null,
    ownerId: FIXTURE_OWNER_ID,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}

/** Minimal in-memory fake so PaymentCustomerService's business rules can be tested without a database. */
export class FakePaymentCustomerStore {
  paymentCustomers: PaymentCustomer[] = [];

  async findAll(ownerId?: number): Promise<PaymentCustomer[]> {
    return ownerId === undefined ? this.paymentCustomers : this.paymentCustomers.filter((m) => m.ownerId === ownerId);
  }

  async findById(id: number, ownerId?: number): Promise<PaymentCustomer | null> {
    return (ownerId === undefined ? this.paymentCustomers : this.paymentCustomers.filter((m) => m.ownerId === ownerId)).find((m) => m.id === id) ?? null;
  }


  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: PaymentCustomer[]; total: number }> {
    const rows = ownerId === undefined ? this.paymentCustomers : this.paymentCustomers.filter((m) => m.ownerId === ownerId);
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }


  async create(data: {
    payerId: number;
    providerId: number;
    customerKey: string;
    customerReference: string;
    paymentMethodReference: string | null;
    cardBrand: string | null;
    cardLast4: string | null;
    ownerId: number;
  }): Promise<PaymentCustomer> {
    const created = makePaymentCustomer({ id: this.paymentCustomers.length + 1, ...data });
    this.paymentCustomers.push(created);
    return created;
  }

  async update(id: number, data: Partial<{

  }>, ownerId?: number): Promise<PaymentCustomer | null> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return null;
    const updated = makePaymentCustomer({
      id: existing.id,

      createdAt: existing.createdAt,
    });
    this.paymentCustomers = this.paymentCustomers.map((m) => (m.id === id ? updated : m));
    return updated;
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return;
    this.paymentCustomers = this.paymentCustomers.filter((m) => m.id !== id);
  }
}
