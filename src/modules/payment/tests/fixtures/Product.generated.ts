import { Product } from '../../domain/models/Product';

export const FIXTURE_OWNER_ID = 42;

export function makeProduct(overrides: Partial<{
  id: number;
  key: string;
  name: string;
  description: string | null;
  ownerKey: string | null;
  ownerId: number;
  createdAt: Date;
  updatedAt: Date;
}> = {}): Product {
  return new Product({
    id: 1,
    key: 'sample-key',
    name: 'sample-name',
    description: null,
    ownerKey: 'sample-owner-key',
    ownerId: FIXTURE_OWNER_ID,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}

/** Minimal in-memory fake so ProductService's business rules can be tested without a database. */
export class FakeProductStore {
  products: Product[] = [];

  async findAll(ownerId?: number): Promise<Product[]> {
    return ownerId === undefined ? this.products : this.products.filter((m) => m.ownerId === ownerId);
  }

  async findById(id: number, ownerId?: number): Promise<Product | null> {
    return (ownerId === undefined ? this.products : this.products.filter((m) => m.ownerId === ownerId)).find((m) => m.id === id) ?? null;
  }


  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: Product[]; total: number }> {
    const rows = ownerId === undefined ? this.products : this.products.filter((m) => m.ownerId === ownerId);
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }

  async searchByName(query: string, _limit?: number, ownerId?: number): Promise<Product[]> {
    return (ownerId === undefined ? this.products : this.products.filter((m) => m.ownerId === ownerId)).filter((m) => m.name?.toString().includes(query) ?? false);
  }

  async create(data: {
    key: string;
    name: string;
    description: string | null;
    ownerId: number;
  }): Promise<Product> {
    const created = makeProduct({ id: this.products.length + 1, ...data });
    this.products.push(created);
    return created;
  }

  async update(id: number, data: Partial<{
    key: string;
    name: string;
    description: string | null;
  }>, ownerId?: number): Promise<Product | null> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return null;
    const updated = makeProduct({
      id: existing.id,
      key: data.key ?? existing.key,
      name: data.name ?? existing.name,
      description: data.description ?? existing.description,
      createdAt: existing.createdAt,
    });
    this.products = this.products.map((m) => (m.id === id ? updated : m));
    return updated;
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return;
    this.products = this.products.filter((m) => m.id !== id);
  }
}
