import { Integration } from '../../domain/models/Integration';

export const FIXTURE_OWNER_ID = 42;

export function makeIntegration(overrides: Partial<{
  id: number;
  name: string;
  type: string;
  settings: string;
  secret: string;
  secretHint: string;
  ownerId: number;
  createdAt: Date;
  updatedAt: Date;
}> = {}): Integration {
  return new Integration({
    id: 1,
    name: 'sample-name',
    type: 'sample-type',
    settings: 'sample-settings',
    secret: 'sample-secret',
    secretHint: 'sample-secret-hint',
    ownerId: FIXTURE_OWNER_ID,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}

/** Minimal in-memory fake so IntegrationService's business rules can be tested without a database. */
export class FakeIntegrationStore {
  integrations: Integration[] = [];

  async findAll(ownerId?: number): Promise<Integration[]> {
    return ownerId === undefined ? this.integrations : this.integrations.filter((m) => m.ownerId === ownerId);
  }

  async findById(id: number, ownerId?: number): Promise<Integration | null> {
    return (ownerId === undefined ? this.integrations : this.integrations.filter((m) => m.ownerId === ownerId)).find((m) => m.id === id) ?? null;
  }


  async findPaginated(offset: number, limit: number, ownerId?: number): Promise<{ rows: Integration[]; total: number }> {
    const rows = ownerId === undefined ? this.integrations : this.integrations.filter((m) => m.ownerId === ownerId);
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }

  async searchByName(query: string, _limit?: number, ownerId?: number): Promise<Integration[]> {
    return (ownerId === undefined ? this.integrations : this.integrations.filter((m) => m.ownerId === ownerId)).filter((m) => m.name?.toString().includes(query) ?? false);
  }

  async create(data: {
    name: string;
    type: string;
    settings: string;
    secret: string;
    secretHint: string;
    ownerId: number;
  }): Promise<Integration> {
    const created = makeIntegration({ id: this.integrations.length + 1, ...data });
    this.integrations.push(created);
    return created;
  }

  async update(id: number, data: Partial<{
    name: string;
    settings: string;
  }>, ownerId?: number): Promise<Integration | null> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return null;
    const updated = makeIntegration({
      id: existing.id,
      name: data.name ?? existing.name,
      settings: data.settings ?? existing.settings.toString(),
      createdAt: existing.createdAt,
    });
    this.integrations = this.integrations.map((m) => (m.id === id ? updated : m));
    return updated;
  }

  async softDelete(id: number, ownerId?: number): Promise<void> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return;
    this.integrations = this.integrations.filter((m) => m.id !== id);
  }
}
