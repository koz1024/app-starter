import { FakeProviderStore } from './Provider.generated';
import type { Provider } from '../../domain/models/Provider';

/**
 * Hand-owned wrapper over the generated fake (rewritten on every `generate`): its `update()`
 * only merges the Update DTO's fields, while `ProviderService` also patches `secret` and
 * `secretHint`, which the real store accepts and the generated fake would silently drop.
 */
export class TestProviderStore extends FakeProviderStore {
  async update(id: number, data: Partial<{
    name: string;
    type: string;
    config: string;
    secret: string;
    secretHint: string;
  }>, ownerId?: number): Promise<Provider | null> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return null;
    const updated = existing.withUpdates(data);
    this.providers = this.providers.map((m) => (m.id === id ? updated : m));
    return updated;
  }
}
