import { Injectable } from '@nestjs/common';
import type { Subscription } from '../../domain/models/Subscription';
import { SubscriptionService } from './SubscriptionService';

/** What a payer may do to their own subscription: cancel at the end of the period, or take that back. */
@Injectable()
export class SubscriptionSelfService {
  constructor(private readonly subscriptions: SubscriptionService) {}

  cancelAtPeriodEnd(id: number, payerId: number): Promise<Subscription> {
    return this.subscriptions.cancel(id, 'period_end', { payerId });
  }

  resume(id: number, payerId: number): Promise<Subscription> {
    return this.subscriptions.resume(id, { payerId });
  }
}
