import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { AppDb } from '../../../../shared/persistence/db';
import { charge_events } from '../schemas/charge_events';
import { ChargeEvent } from '../../domain/models/ChargeEvent';

@Injectable()
export class ChargeEventStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  async insert(data: typeof charge_events.$inferInsert): Promise<ChargeEvent> {
    const result = await this.db.insert(charge_events).values(data);
    const rows = await this.db.select().from(charge_events)
      .where(eq(charge_events.id, result[0].insertId)).limit(1);
    if (!rows[0]) throw new Error('Failed to retrieve created charge event');
    return this.toModel(rows[0]);
  }

  async listByChargeId(chargeId: number): Promise<ChargeEvent[]> {
    const rows = await this.db.select().from(charge_events)
      .where(eq(charge_events.chargeId, chargeId))
      .orderBy(charge_events.createdAt, charge_events.id);
    return rows.map((r) => this.toModel(r));
  }

  private toModel(row: typeof charge_events.$inferSelect): ChargeEvent {
    return new ChargeEvent({
      id: row.id,
      chargeId: row.chargeId,
      type: row.type,
      payload: row.payload,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
