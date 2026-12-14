import { BadRequestException, Injectable } from '@nestjs/common';
import { SecretBox } from '../../../../shared/crypto/SecretBox';

/** The keys a provider is called with. Stripe: `secretKey` and `webhookSecret`. */
export interface ProviderKeys {
  secretKey?: string;
  webhookSecret?: string;
}

/** The config keys that are secrets: refused inside `config`, sealed into `secret` instead. */
export const SECRET_KEYS = ['secretKey', 'webhookSecret'] as const;

/** What `ProviderCredentials.configFor` reads: a stored provider, or a test double of one. */
interface ProviderLike {
  config: { toJSON(): unknown };
  secret?: string;
}

/**
 * The one place provider keys are sealed and read. Every gateway call takes its config from
 * `configFor`, so a key is decrypted only for the call that needs it, never stored in clear and
 * never returned to a client.
 */
@Injectable()
export class ProviderCredentials {
  constructor(private readonly secretBox: SecretBox) {}

  /** The provider's settings plus its decrypted keys: what a gateway needs. Never send it to a client. */
  configFor(provider: ProviderLike): Record<string, unknown> {
    const settings = provider.config.toJSON();
    const base = settings && typeof settings === 'object' && !Array.isArray(settings) ? (settings as Record<string, unknown>) : {};
    return { ...base, ...this.open(provider.secret ?? '') };
  }

  /** The sealed `secret` and the `secretHint` for these keys. */
  seal(keys: ProviderKeys): { secret: string; secretHint: string } {
    const clean = Object.fromEntries(
      SECRET_KEYS.map((k) => [k, keys[k]?.trim()]).filter(([, v]) => typeof v === 'string' && v !== ''),
    ) as ProviderKeys;
    return {
      secret: this.secretBox.seal(JSON.stringify(clean)),
      secretHint: clean.secretKey ? this.secretBox.hint(clean.secretKey) : '',
    };
  }

  /** The keys sealed in `secret`; none for an empty value. */
  open(secret: string): ProviderKeys {
    if (!secret) return {};
    const parsed = JSON.parse(this.secretBox.open(secret)) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as ProviderKeys) : {};
  }

  /** A `config` JSON string must not carry keys: they go in the key fields, which are sealed. */
  assertNoKeysIn(config: string | undefined): void {
    if (!config?.trim()) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(config);
    } catch {
      return; // the domain's JSON check reports it
    }
    if (parsed && typeof parsed === 'object' && SECRET_KEYS.some((k) => k in (parsed as object))) {
      throw new BadRequestException('Keys go in the secretKey and webhookSecret fields, not in config');
    }
  }
}
