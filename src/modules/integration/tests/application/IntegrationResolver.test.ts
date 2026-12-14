import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { IntegrationResolver } from '../../application/services/IntegrationResolver';
import { IntegrationService } from '../../application/services/IntegrationService';
import { PlatformIntegrations } from '../../application/services/PlatformIntegrations';
import { IntegrationNotConfiguredError } from '../../application/services/IntegrationErrors';
import type { IntegrationStore } from '../../infrastructure/stores/IntegrationStore';
import type { SecretBox } from '../../../../shared/crypto/SecretBox';
import { makeIntegration, TestIntegrationStore, FIXTURE_OWNER_ID } from '../fixtures/integrations';

class FakeSecretBox {
  seal(plain: string): string { return `sealed:${plain}`; }
  open(sealed: string): string { return sealed.replace(/^sealed:/, ''); }
  hint(plain: string): string { return `••••${plain.slice(-4)}`; }
}

describe('IntegrationResolver', () => {
  let store: TestIntegrationStore;
  let service: IntegrationService;
  let secretBox: FakeSecretBox;
  let resolver: IntegrationResolver;

  beforeEach(() => {
    store = new TestIntegrationStore();
    secretBox = new FakeSecretBox();
    service = new IntegrationService(store as unknown as IntegrationStore, secretBox as unknown as SecretBox);
    resolver = new IntegrationResolver(
      store as unknown as IntegrationStore,
      service,
      secretBox as unknown as SecretBox,
      new PlatformIntegrations(),
    );
  });

  it('resolves an explicit integrationId owned by the caller', async () => {
    store.integrations.push(makeIntegration({
      id: 1, ownerId: FIXTURE_OWNER_ID, type: 'OpenRouter', secret: 'sealed:sk-1', settings: '{"defaultModel":"m"}',
    }));

    const resolved = await resolver.resolve(FIXTURE_OWNER_ID, 'llm', 1);

    assert.equal(resolved.source, 'owner');
    assert.equal(resolved.integrationId, 1);
    assert.equal(resolved.config.apiKey, 'sk-1');
    assert.equal(resolved.config.defaultModel, 'm');
  });

  it('rejects an explicit integrationId that belongs to someone else', async () => {
    store.integrations.push(makeIntegration({ id: 1, ownerId: 777, type: 'OpenRouter' }));
    await assert.rejects(() => resolver.resolve(FIXTURE_OWNER_ID, 'llm', 1), BadRequestException);
  });

  it('rejects an explicit integrationId of the wrong kind', async () => {
    store.integrations.push(makeIntegration({ id: 1, ownerId: FIXTURE_OWNER_ID, type: 'OpenRouter' }));
    await assert.rejects(() => resolver.resolve(FIXTURE_OWNER_ID, 'email', 1), BadRequestException);
  });

  it('falls back to the owner\'s integration of that kind when no integrationId is given', async () => {
    store.integrations.push(makeIntegration({ id: 1, ownerId: FIXTURE_OWNER_ID, type: 'OpenRouter' }));

    const resolved = await resolver.resolve(FIXTURE_OWNER_ID, 'llm');
    assert.equal(resolved.integrationId, 1);
  });

  it('throws IntegrationNotConfiguredError when there is no id, no owner integration, and no platform integration', async () => {
    await assert.rejects(() => resolver.resolve(FIXTURE_OWNER_ID, 'email'), IntegrationNotConfiguredError);
  });
});
