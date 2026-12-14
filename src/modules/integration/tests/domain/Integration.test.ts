import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Integration } from '../../domain/models/Integration';
import { makeIntegration } from '../fixtures/integrations';

describe('Integration', () => {
  describe('construction', () => {
    it('rejects an unknown type', () => {
      assert.throws(() => makeIntegration({ type: 'Sendgrid' }), /Invalid integration type/);
    });

    it('rejects settings that are not valid JSON', () => {
      assert.throws(() => makeIntegration({ settings: 'not json' }), /Invalid JSON/);
    });
  });

  describe('withUpdates', () => {
    it('returns a new instance with only the given fields changed', () => {
      const integration = makeIntegration({ name: 'Old Name' });
      const updated = integration.withUpdates({ name: 'New Name' });

      assert.equal(updated.name, 'New Name');
      assert.equal(integration.name, 'Old Name', 'original instance must stay untouched');
      assert.notEqual(updated, integration);
    });

    it('bumps updatedAt', () => {
      const integration = makeIntegration({ updatedAt: new Date('2024-01-01T00:00:00Z') });
      const updated = integration.withUpdates({ name: 'New Name' });
      assert.ok(updated.updatedAt.getTime() > integration.updatedAt.getTime());
    });

    it('leaves type unchanged — it has no updatable field for it', () => {
      const integration = makeIntegration({ type: 'Resend' });
      const updated = integration.withUpdates({ name: 'Renamed' });
      assert.equal(updated.type.toString(), 'Resend');
    });
  });

  describe('toJSON', () => {
    it('includes settings and secretHint but never the raw secret', () => {
      const integration = new Integration({
        id: 7,
        name: 'My OpenRouter account',
        type: 'OpenRouter',
        settings: '{"defaultModel":"openai/gpt-4o-mini"}',
        secret: 'v1:sealed-ciphertext',
        secretHint: '••••wxyz',
        ownerId: 3,
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: new Date('2024-01-02T00:00:00Z'),
      });

      const json = integration.toJSON() as Record<string, unknown>;
      assert.equal(json.name, 'My OpenRouter account');
      assert.equal(json.type, 'OpenRouter');
      assert.deepEqual(json.settings, { defaultModel: 'openai/gpt-4o-mini' });
      assert.equal(json.secretHint, '••••wxyz');
      assert.equal('secret' in json, false, 'toJSON must never expose the sealed secret');
    });
  });
});
