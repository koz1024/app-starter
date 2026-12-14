import { ChargeEvent } from '../../domain/models/ChargeEvent';

export const FIXTURE_OWNER_ID = 42;

export function makeChargeEvent(overrides: Partial<{
  id: number;
  chargeId: number;
  type: string;
  payload: string;
  createdAt: Date;
  updatedAt: Date;
}> = {}): ChargeEvent {
  return new ChargeEvent({
    id: 1,
    chargeId: 1,
    type: 'created',
    payload: '{}',
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}

/** Minimal in-memory fake so ChargeEventService's business rules can be tested without a database. */
export class FakeChargeEventStore {
  chargeEvents: ChargeEvent[] = [];

  async findAll(): Promise<ChargeEvent[]> {
    return this.chargeEvents;
  }

  async findById(id: number): Promise<ChargeEvent | null> {
    return (this.chargeEvents).find((m) => m.id === id) ?? null;
  }


  async findPaginated(offset: number, limit: number): Promise<{ rows: ChargeEvent[]; total: number }> {
    const rows = this.chargeEvents;
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  }


  async insert(data: {
    chargeId: number;
    type: string;
    payload: string;
  }): Promise<ChargeEvent> {
    return this.create(data);
  }

  async listByChargeId(chargeId: number): Promise<ChargeEvent[]> {
    return this.chargeEvents.filter((m) => m.chargeId === chargeId);
  }

  async create(data: {
    chargeId: number;
    type: string;
    payload: string;
  }): Promise<ChargeEvent> {
    const created = makeChargeEvent({ id: this.chargeEvents.length + 1, ...data });
    this.chargeEvents.push(created);
    return created;
  }
}
