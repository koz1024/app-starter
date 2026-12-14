import { Injectable } from '@nestjs/common';
import { ChargeService } from './ChargeService';
import { ChargeEventService } from './ChargeEventService';
import { PurchaseService } from './PurchaseService';
import { Charge } from '../../domain/models/Charge';
import type { ChargeItem } from '../../domain/models/ChargeItem';
import { EventBus } from '../../../../shared/events/EventBus';
import { chargeCanceled, chargeFailed, chargeOutcome, chargePaid } from '../events/ChargeEvents';

/** Records what became of a charge. Used by the provider's webhooks and by one-click charges. */
@Injectable()
export class ChargeSettlementService {
  constructor(
    private readonly chargeService: ChargeService,
    private readonly chargeEventService: ChargeEventService,
    private readonly purchaseService: PurchaseService,
    private readonly eventBus: EventBus,
  ) {}

  /**
   * Records a charge's outcome and, when the charge actually changed state,
   * tells the rest of the app. Replays and late/contradictory notifications
   * (a cancel after a payment) change nothing and publish nothing.
   */
  async settle(
    chargeId: number,
    status: 'paid' | 'failed' | 'canceled',
    providerReference: string | null,
    payload: unknown,
    paymentReference: string | null = null,
  ): Promise<Charge> {
    const charge = await this.chargeService.findById(chargeId);
    await this.chargeEventService.append(charge.id, 'webhook_received', payload);
    if (charge.status.toString() === status) return charge;
    if (charge.status.isPaid() && status !== 'paid') return charge;
    // Before the status changes: a crash in between leaves the charge pending, so Stripe's retry records them again.
    if (status === 'paid') await this.purchaseService.recordForCharge(charge);
    // Compare-and-set: of concurrent replays only the one that moves the status goes on to announce it.
    // A payment wins over a failed/canceled row that raced it: when it loses to one, it moves on from there.
    let current = charge;
    let updated: Charge | null = null;
    for (let attempt = 0; attempt < 3 && !updated; attempt++) {
      updated = await this.chargeService.transitionStatus(current.id, current.status.toString(), status, {
        providerReference: providerReference ?? current.providerReference,
        paymentReference: paymentReference ?? current.paymentReference,
        paidAt: status === 'paid' ? new Date() : current.paidAt,
      });
      if (updated) break;
      current = await this.chargeService.findById(charge.id);
      if (status !== 'paid' || current.status.isPaid()) return current;
    }
    if (!updated) return current;
    await this.chargeEventService.append(updated.id, status, { providerReference });
    const items = await this.chargeService.itemsOf(updated.id);
    await this.eventBus.publish(outcomeEvent(status, updated, items));
    return updated;
  }
}

function outcomeEvent(status: 'paid' | 'failed' | 'canceled', charge: Charge, items: ChargeItem[]) {
  const outcome = chargeOutcome(charge, items);
  if (status === 'paid') return chargePaid(outcome);
  if (status === 'failed') return chargeFailed(outcome);
  return chargeCanceled(outcome);
}
