import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { SecretBox } from '../SecretBox';

function fakeConfig(value: string | undefined): ConfigService {
  return {
    getOrThrow: (key: string) => {
      if (key !== 'SECRETS_KEY' || value === undefined) throw new Error(`Missing config: ${key}`);
      return value;
    },
  } as unknown as ConfigService;
}

const VALID_KEY = randomBytes(32).toString('base64');

describe('SecretBox', () => {
  it('seals and opens back to the original plaintext', () => {
    const box = new SecretBox(fakeConfig(VALID_KEY));
    const sealed = box.seal('sk-super-secret');
    assert.notEqual(sealed, 'sk-super-secret');
    assert.equal(box.open(sealed), 'sk-super-secret');
  });

  it('produces a different ciphertext each time (random IV)', () => {
    const box = new SecretBox(fakeConfig(VALID_KEY));
    assert.notEqual(box.seal('same-value'), box.seal('same-value'));
  });

  it('rejects a tampered ciphertext', () => {
    const box = new SecretBox(fakeConfig(VALID_KEY));
    const sealed = box.seal('sk-super-secret');
    const parts = sealed.split(':');
    const tamperedByte = Buffer.from(parts[3], 'base64');
    tamperedByte[0] ^= 0xff;
    parts[3] = tamperedByte.toString('base64');
    assert.throws(() => box.open(parts.join(':')));
  });

  it('rejects opening with the wrong key', () => {
    const sealed = new SecretBox(fakeConfig(VALID_KEY)).seal('sk-super-secret');
    const otherBox = new SecretBox(fakeConfig(randomBytes(32).toString('base64')));
    assert.throws(() => otherBox.open(sealed));
  });

  it('rejects a key that is not 32 bytes', () => {
    const box = new SecretBox(fakeConfig(Buffer.from('too-short').toString('base64')));
    assert.throws(() => box.seal('x'));
  });

  it('fails only on first use, not at construction, when SECRETS_KEY is missing', () => {
    const box = new SecretBox(fakeConfig(undefined));
    assert.throws(() => box.seal('x'));
  });

  it('hint masks all but the last 4 characters', () => {
    const box = new SecretBox(fakeConfig(VALID_KEY));
    assert.equal(box.hint('sk-1234abcd'), '••••abcd');
  });
});
