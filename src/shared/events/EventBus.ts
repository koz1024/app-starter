import { Injectable, Logger } from '@nestjs/common';

export interface DomainEvent<TPayload = unknown> {
  readonly type: string;
  readonly occurredAt: Date;
  readonly payload: TPayload;
}

export type EventHandler<E extends DomainEvent = DomainEvent> = (event: E) => void | Promise<void>;

/**
 * In-process publish/subscribe for facts other modules may react to
 * ("a charge was paid", "a user registered").
 *
 * Handlers run after the publisher's own write. A failing handler is logged and
 * never surfaces to the publisher: an email failure must not fail a checkout.
 */
@Injectable()
export class EventBus {
  private readonly logger = new Logger(EventBus.name);
  private readonly handlers = new Map<string, EventHandler[]>();

  on<E extends DomainEvent>(type: E['type'], handler: EventHandler<E>): void {
    const list = this.handlers.get(type) ?? [];
    list.push(handler as EventHandler);
    this.handlers.set(type, list);
  }

  async publish(event: DomainEvent): Promise<void> {
    for (const handler of this.handlers.get(event.type) ?? []) {
      try {
        await handler(event);
      } catch (error) {
        this.logger.error(`Handler for "${event.type}" failed: ${(error as Error)?.message ?? error}`);
      }
    }
  }
}

export function domainEvent<TType extends string, TPayload>(
  type: TType,
  payload: TPayload,
): DomainEvent<TPayload> & { readonly type: TType } {
  return { type, occurredAt: new Date(), payload };
}
