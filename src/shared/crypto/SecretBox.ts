import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const VERSION = 'v1';

/**
 * Encrypts secrets (integration API keys) at rest with a single symmetric key
 * from `SECRETS_KEY` — 32 raw bytes, base64-encoded. The `v1:` prefix on every
 * sealed value leaves room for a future key rotation (a `v2` scheme that tries
 * a new key and falls back to the old one).
 *
 * The key is read lazily, on first `seal`/`open` call, not in a constructor —
 * so booting the app (e.g. `start:dev` before `.env` has `SECRETS_KEY` set)
 * doesn't fail until something actually needs to encrypt or decrypt.
 */
@Injectable()
export class SecretBox {
  private key: Buffer | undefined;

  constructor(private readonly config: ConfigService) {}

  seal(plain: string): string {
    const key = this.resolveKey();
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv(ALGORITHM, key, iv);
    const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [VERSION, iv.toString('base64'), tag.toString('base64'), ciphertext.toString('base64')].join(':');
  }

  open(sealed: string): string {
    const key = this.resolveKey();
    const parts = sealed.split(':');
    if (parts.length !== 4 || parts[0] !== VERSION) {
      throw new Error('Unrecognized secret format');
    }
    const [, ivB64, tagB64, ciphertextB64] = parts;
    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    const ciphertext = Buffer.from(ciphertextB64, 'base64');
    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plain.toString('utf8');
  }

  /** Last 4 chars of the plaintext, masked — shown in the UI instead of the key itself. */
  hint(plain: string): string {
    const tail = plain.trim().slice(-4);
    return `••••${tail}`;
  }

  private resolveKey(): Buffer {
    if (this.key) return this.key;
    const raw = this.config.getOrThrow<string>('SECRETS_KEY');
    const key = Buffer.from(raw, 'base64');
    if (key.length !== 32) {
      throw new Error('SECRETS_KEY must decode to exactly 32 bytes (base64-encoded)');
    }
    this.key = key;
    return key;
  }
}
