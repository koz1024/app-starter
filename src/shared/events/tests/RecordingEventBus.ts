import { EventBus } from '../EventBus';
import type { DomainEvent } from '../EventBus';

/** An EventBus for tests that remembers what was published. */
export class RecordingEventBus extends EventBus {
  readonly published: DomainEvent[] = [];

  async publish(event: DomainEvent): Promise<void> {
    this.published.push(event);
    await super.publish(event);
  }

  ofType<E extends DomainEvent>(type: E['type']): E[] {
    return this.published.filter((e) => e.type === type) as E[];
  }
}
