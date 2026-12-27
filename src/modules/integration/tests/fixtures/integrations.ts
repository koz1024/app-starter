import { FakeIntegrationStore, makeIntegration as generatedMakeIntegration, FIXTURE_OWNER_ID } from './Integration.generated';
import type { Integration } from '../../domain/models/Integration';

export { FakeIntegrationStore, FIXTURE_OWNER_ID };

/** The generated factory with a sealed-looking secret and a masked hint. */
export function makeIntegration(overrides: Parameters<typeof generatedMakeIntegration>[0] = {}): Integration {
  return generatedMakeIntegration({ secret: 'sealed-secret', secretHint: '••••abcd', ...overrides });
}
