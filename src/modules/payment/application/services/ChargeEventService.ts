import { Injectable } from '@nestjs/common';
import { ChargeEventStore } from '../../infrastructure/stores/ChargeEventStore';
import { ChargeEvent } from '../../domain/models/ChargeEvent';

@Injectable()
export class ChargeEventService {
  constructor(private readonly chargeEventStore: ChargeEventStore) {}

  async append(chargeId: number, type: string, payload: unknown = {}): Promise<ChargeEvent> {
    return this.chargeEventStore.insert({
      chargeId,
      type,
      payload: JSON.stringify(payload ?? {}),
    });
  }

  async listByChargeId(chargeId: number): Promise<ChargeEvent[]> {
    return this.chargeEventStore.listByChargeId(chargeId);
  }
}
