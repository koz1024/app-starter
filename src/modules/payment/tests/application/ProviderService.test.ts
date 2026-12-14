import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ProviderService } from '../../application/services/ProviderService';
import { FIXTURE_OWNER_ID, makeProvider } from '../fixtures/Provider.generated';
import { TestProviderStore } from '../fixtures/providers';
import type { ProviderStore } from '../../infrastructure/stores/ProviderStore';
import { testCredentials } from '../fixtures/credentials';

describe('ProviderService', () => {
  let store: TestProviderStore;
  let service: ProviderService;
  const credentials = testCredentials();

  beforeEach(() => {
    store = new TestProviderStore();
    service = new ProviderService(store as unknown as ProviderStore, credentials);
  });

  const create = () => service.create({
    name: 'Live Stripe',
    type: 'Stripe',
    config: '{"currency":"usd"}',
    secretKey: 'sk_test_abcd1234',
    webhookSecret: 'whsec_wxyz',
    ownerId: FIXTURE_OWNER_ID,
  });

  it('seals the keys on create and keeps only a hint in clear', async () => {
    const provider = await create();
    assert.equal(provider.name, 'Live Stripe');
    assert.ok(provider.secret.startsWith('v1:'));
    assert.ok(!provider.secret.includes('sk_test'));
    assert.equal(provider.secretHint, '••••1234');
    assert.deepEqual(credentials.open(provider.secret), { secretKey: 'sk_test_abcd1234', webhookSecret: 'whsec_wxyz' });
  });

  it('never puts the keys in toJSON', async () => {
    const json = JSON.stringify((await create()).toJSON());
    assert.ok(!json.includes('sk_test_abcd1234'));
    assert.ok(!json.includes('whsec_wxyz'));
    assert.ok(!json.includes('"secret"'));
  });

  it('gives gateways the settings plus the decrypted keys', async () => {
    assert.deepEqual(credentials.configFor(await create()), { currency: 'usd', secretKey: 'sk_test_abcd1234', webhookSecret: 'whsec_wxyz' });
  });

  it('refuses keys inside config with a 400', async () => {
    await assert.rejects(
      () => service.create({ name: 'X', type: 'Stripe', config: '{"secretKey":"sk_test"}', ownerId: FIXTURE_OWNER_ID }),
      BadRequestException,
    );
    const p = await create();
    await assert.rejects(() => service.update(p.id, { config: '{"webhookSecret":"w"}' }), BadRequestException);
  });

  it('keeps the stored keys when an update leaves them blank or out', async () => {
    const p = await create();
    const renamed = await service.update(p.id, { name: 'Renamed', secretKey: '  ' });
    assert.equal(renamed.secretHint, '••••1234');
    assert.deepEqual(credentials.open(renamed.secret), { secretKey: 'sk_test_abcd1234', webhookSecret: 'whsec_wxyz' });
  });

  it('replaces only the key that was sent', async () => {
    const p = await create();
    const rekeyed = await service.update(p.id, { secretKey: 'sk_test_new_9999' });
    assert.equal(rekeyed.secretHint, '••••9999');
    assert.deepEqual(credentials.open(rekeyed.secret), { secretKey: 'sk_test_new_9999', webhookSecret: 'whsec_wxyz' });
  });

  it('scopes findById to the owner', async () => {
    store.providers.push(makeProvider({ id: 5, ownerId: FIXTURE_OWNER_ID }));
    await assert.rejects(() => service.findById(5, 99), NotFoundException);
  });

  it('updates name and type', async () => {
    store.providers.push(makeProvider({ id: 5, ownerId: FIXTURE_OWNER_ID, name: 'Old' }));
    const updated = await service.update(5, { name: 'New', type: 'Stripe' }, FIXTURE_OWNER_ID);
    assert.equal(updated.name, 'New');
    assert.equal(updated.type.toString(), 'Stripe');
  });
});
