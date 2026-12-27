import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { jwtUser } from '../../../../shared/tests/support/users';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { IntegrationService } from '../../application/services/IntegrationService';
import type { IntegrationStore } from '../../infrastructure/stores/IntegrationStore';
import type { SecretBox } from '../../../../shared/crypto/SecretBox';
import { makeIntegration, FakeIntegrationStore, FIXTURE_OWNER_ID } from '../fixtures/integrations';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

const owner: JwtUser = jwtUser(FIXTURE_OWNER_ID, { email: 'owner@example.com', role: 'user' });
const otherUser: JwtUser = jwtUser(99, { email: 'other@example.com', role: 'user' });

/** Reversible stand-in for real AES-GCM — IntegrationService only cares that seal/open round-trip. */
class FakeSecretBox {
  seal(plain: string): string {
    return `sealed:${plain}`;
  }

  open(sealed: string): string {
    return sealed.replace(/^sealed:/, '');
  }

  hint(plain: string): string {
    return `••••${plain.slice(-4)}`;
  }
}

describe('IntegrationService', () => {
  let store: FakeIntegrationStore;
  let service: IntegrationService;

  beforeEach(() => {
    store = new FakeIntegrationStore();
    service = new IntegrationService(store as unknown as IntegrationStore, new FakeSecretBox() as unknown as SecretBox);
  });

  describe('create', () => {
    it('seals the api key and stores a hint, never the plaintext', async () => {
      const integration = await service.create({
        name: 'My OpenRouter account', type: 'OpenRouter', settings: '{}', apiKey: 'sk-or-1234abcd', ownerId: owner.sub,
      });
      assert.equal(integration.secret, 'sealed:sk-or-1234abcd');
      assert.equal(integration.secretHint, '••••abcd');
    });

    it('rejects an unknown type as a 400', async () => {
      await assert.rejects(
        () => service.create({ name: 'X', type: 'Sendgrid', settings: '{}', apiKey: 'key', ownerId: owner.sub }),
        BadRequestException,
      );
    });

    it('rejects settings that do not match the type as a 400', async () => {
      await assert.rejects(
        () => service.create({ name: 'X', type: 'Resend', settings: '{}', apiKey: 'key', ownerId: owner.sub }),
        BadRequestException,
      );
    });

    it('rejects a blank api key as a 400', async () => {
      await assert.rejects(
        () => service.create({ name: 'X', type: 'OpenRouter', settings: '{}', apiKey: '   ', ownerId: owner.sub }),
        BadRequestException,
      );
    });

    it('rejects a second integration of the same kind as a 400', async () => {
      await service.create({ name: 'First', type: 'OpenRouter', settings: '{}', apiKey: 'key-1', ownerId: owner.sub });
      await assert.rejects(
        () => service.create({ name: 'Second', type: 'OpenRouter', settings: '{}', apiKey: 'key-2', ownerId: owner.sub }),
        BadRequestException,
      );
    });

    it('rejects a second email integration even of a different type (Mailgun after Resend — same kind)', async () => {
      await service.create({ name: 'First', type: 'Resend', settings: '{"fromEmail":"a@b.com"}', apiKey: 'key-1', ownerId: owner.sub });
      await assert.rejects(
        () => service.create({
          name: 'Second', type: 'Mailgun', settings: '{"domain":"mg.x.com","region":"us","fromEmail":"a@b.com"}', apiKey: 'key-2', ownerId: owner.sub,
        }),
        BadRequestException,
      );
    });

    it('allows one integration of each kind independently', async () => {
      await service.create({ name: 'LLM', type: 'OpenRouter', settings: '{}', apiKey: 'key-1', ownerId: owner.sub });
      const email = await service.create({
        name: 'Email', type: 'Resend', settings: '{"fromEmail":"a@b.com"}', apiKey: 'key-2', ownerId: owner.sub,
      });
      assert.equal(email.name, 'Email');
    });

    it('does not let one owner\'s integration block another owner\'s integration of the same kind', async () => {
      await service.create({ name: 'Owner A', type: 'OpenRouter', settings: '{}', apiKey: 'key-1', ownerId: owner.sub });
      const other = await service.create({ name: 'Owner B', type: 'OpenRouter', settings: '{}', apiKey: 'key-2', ownerId: otherUser.sub });
      assert.equal(other.name, 'Owner B');
    });
  });

  describe('update', () => {
    beforeEach(() => {
      store.integrations.push(makeIntegration({ id: 5, ownerId: owner.sub, name: 'Old Name', secret: 'sealed:old-key', secretHint: '••••-key' }));
    });

    it('updates the name for the owner', async () => {
      const updated = await service.update(5, { name: 'New Name' }, owner.sub);
      assert.equal(updated.name, 'New Name');
    });

    it('keeps the existing secret when apiKey is blank or omitted', async () => {
      const updated = await service.update(5, { name: 'New Name', apiKey: '' }, owner.sub);
      assert.equal(updated.secret, 'sealed:old-key');
    });

    it('reseals the secret when a new apiKey is given', async () => {
      const updated = await service.update(5, { apiKey: 'new-key-wxyz' }, owner.sub);
      assert.equal(updated.secret, 'sealed:new-key-wxyz');
      assert.equal(updated.secretHint, '••••wxyz');
    });

    it('validates new settings against the existing type', async () => {
      await assert.rejects(() => service.update(5, { settings: 'not json' }, owner.sub), BadRequestException);
    });

    it('throws NotFoundException when ownerId does not match', async () => {
      await assert.rejects(() => service.update(5, { name: 'New Name' }, otherUser.sub), NotFoundException);
    });
  });

  describe('delete', () => {
    it('removes the integration so its kind resolves to "not configured" again', async () => {
      store.integrations.push(makeIntegration({ id: 1, ownerId: owner.sub, type: 'OpenRouter' }));
      await service.delete(1, owner.sub);
      assert.equal(await service.findByKind('llm', owner.sub), null);
    });

    it('throws NotFoundException when ownerId does not match', async () => {
      store.integrations.push(makeIntegration({ id: 5, ownerId: owner.sub }));
      await assert.rejects(() => service.delete(5, otherUser.sub), NotFoundException);
    });
  });

  describe('findByKind', () => {
    beforeEach(() => {
      store.integrations.push(makeIntegration({ id: 1, ownerId: owner.sub, type: 'OpenRouter' }));
      store.integrations.push(makeIntegration({ id: 2, ownerId: owner.sub, type: 'Resend', settings: '{"fromEmail":"a@b.com"}' }));
    });

    it('finds the owner\'s integration of the given kind, across provider types', async () => {
      const email = await service.findByKind('email', owner.sub);
      assert.equal(email?.id, 2);
    });

    it('returns null when the owner has no integration of that kind', async () => {
      const email = await service.findByKind('email', otherUser.sub);
      assert.equal(email, null);
    });
  });
});
