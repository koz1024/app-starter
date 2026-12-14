import { Provider } from '../../domain/models/Provider';

export const FIXTURE_OWNER_ID = 42;

export function makeProvider(overrides: Partial<{
  id: number;
  name: string;
  type: string;
  config: string;
  secret: string;
  secretHint: string;
  ownerId: number;
  createdAt: Date;
  updatedAt: Date;
}> = {}): Provider {
  return new Provider({
    id: 1,
    name: 'sample-name',
    type: 'Stripe',
    config: '{}',
    secret: 'sample-secret',
    secretHint: 'sample-secret-hint',
    ownerId: FIXTURE_OWNER_ID,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}

/** Minimal in-memory fake so ProviderService's business rules can be tested without a database. */
export class FakeProviderStore {
  providers: Provider[] = [];

  async findAll(ownerId?: number): Promise<Provider[]> {
    return ownerId === undefined ? this.providers : this.providers.filter((m) => m.ownerId === ownerId);
  }

  async findById(id: number, ownerId?: number): Promise<Provider | null> {
    return (ownerId === undefined ? this.providers : this.providers.filter((m) => m.ownerId === ownerId)).find((m) => m.id === id) ?? null;
  }


  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: Provider[]; total: number }> {
    const rows = ownerId === undefined ? this.providers : this.providers.filter((m) => m.ownerId === ownerId);
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }

  async searchByName(query: string, _limit?: number, ownerId?: number): Promise<Provider[]> {
    return (ownerId === undefined ? this.providers : this.providers.filter((m) => m.ownerId === ownerId)).filter((m) => m.name?.toString().includes(query) ?? false);
  }

  async create(data: {
    name: string;
    type: string;
    config: string;
    secret: string;
    secretHint: string;
    ownerId: number;
  }): Promise<Provider> {
    const created = makeProvider({ id: this.providers.length + 1, ...data });
    this.providers.push(created);
    return created;
  }

  async update(id: number, data: Partial<{
    name: string;
    type: string;
    config: string;
  }>, ownerId?: number): Promise<Provider | null> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return null;
    const updated = makeProvider({
      id: existing.id,
      name: data.name ?? existing.name,
      type: data.type ?? existing.type.toString(),
      config: data.config ?? existing.config.toString(),
      createdAt: existing.createdAt,
    });
    this.providers = this.providers.map((m) => (m.id === id ? updated : m));
    return updated;
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return;
    this.providers = this.providers.filter((m) => m.id !== id);
  }
}
