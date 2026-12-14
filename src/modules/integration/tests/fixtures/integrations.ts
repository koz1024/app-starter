import { FakeIntegrationStore, makeIntegration as generatedMakeIntegration, FIXTURE_OWNER_ID } from './Integration.generated';
import type { Integration } from '../../domain/models/Integration';

export { FIXTURE_OWNER_ID };

/**
 * Hand-owned wrappers over the generated Integration fixture (rewritten on every
 * `generate`): its default `type` ('sample-type') fails `IntegrationType`'s
 * validation, so every call needs a real one. Also, the generated fake's
 * `update()` only merges `name`/`settings` (the spliced Update DTO's shape) —
 * `IntegrationService` patches `secret`/`secretHint` too, which the real
 * Drizzle-backed store accepts but the generated fake would silently drop.
 */
export function makeIntegration(overrides: Parameters<typeof generatedMakeIntegration>[0] = {}): Integration {
  return generatedMakeIntegration({
    type: 'OpenRouter',
    settings: '{}',
    secret: 'sealed-secret',
    secretHint: '••••abcd',
    ...overrides,
  });
}

export class TestIntegrationStore extends FakeIntegrationStore {
  async update(id: number, data: Partial<{
    name: string;
    settings: string;
    secret: string;
    secretHint: string;
  }>, ownerId?: number): Promise<Integration | null> {
    const existing = await this.findById(id, ownerId);
    if (!existing) return null;
    const updated = existing.withUpdates(data);
    this.integrations = this.integrations.map((m) => (m.id === id ? updated : m));
    return updated;
  }
}
