import { ProductProviderRef } from '../../domain/models/ProductProviderRef';

export const FIXTURE_OWNER_ID = 42;

export function makeProductProviderRef(overrides: Partial<{
  id: number;
  productId: number;
  providerId: number;
  refKey: string;
  productReference: string;
  ownerId: number;
  createdAt: Date;
  updatedAt: Date;
}> = {}): ProductProviderRef {
  return new ProductProviderRef({
    id: 1,
    productId: 1,
    providerId: 1,
    refKey: 'sample-ref-key',
    productReference: 'sample-product-reference',
    ownerId: FIXTURE_OWNER_ID,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}

/** Minimal in-memory fake so ProductProviderRefService's business rules can be tested without a database. */
export class FakeProductProviderRefStore {
  productProviderRefs: ProductProviderRef[] = [];

  async findAll(ownerId?: number): Promise<ProductProviderRef[]> {
    return ownerId === undefined ? this.productProviderRefs : this.productProviderRefs.filter((m) => m.ownerId === ownerId);
  }

  async findById(id: number, ownerId?: number): Promise<ProductProviderRef | null> {
    return (ownerId === undefined ? this.productProviderRefs : this.productProviderRefs.filter((m) => m.ownerId === ownerId)).find((m) => m.id === id) ?? null;
  }


  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: ProductProviderRef[]; total: number }> {
    const rows = ownerId === undefined ? this.productProviderRefs : this.productProviderRefs.filter((m) => m.ownerId === ownerId);
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }


  async create(data: {
    productId: number;
    providerId: number;
    refKey: string;
    productReference: string;
    ownerId: number;
  }): Promise<ProductProviderRef> {
    const created = makeProductProviderRef({ id: this.productProviderRefs.length + 1, ...data });
    this.productProviderRefs.push(created);
    return created;
  }

  async update(id: number, data: Partial<{

  }>, ownerId?: number): Promise<ProductProviderRef | null> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return null;
    const updated = makeProductProviderRef({
      id: existing.id,

      createdAt: existing.createdAt,
    });
    this.productProviderRefs = this.productProviderRefs.map((m) => (m.id === id ? updated : m));
    return updated;
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return;
    this.productProviderRefs = this.productProviderRefs.filter((m) => m.id !== id);
  }
}
