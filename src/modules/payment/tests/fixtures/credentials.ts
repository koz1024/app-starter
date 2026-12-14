import { SecretBox } from '../../../../shared/crypto/SecretBox';
import { ProviderCredentials } from '../../application/services/ProviderCredentials';

/** A fixed test key: 32 bytes, base64. */
export const TEST_SECRETS_KEY = Buffer.alloc(32, 7).toString('base64');

export function testSecretBox(): SecretBox {
  return new SecretBox({ getOrThrow: () => TEST_SECRETS_KEY } as never);
}

/** The real resolver over a test key. Providers faked as `{ config }` without `secret` read their keys from `config`. */
export function testCredentials(): ProviderCredentials {
  return new ProviderCredentials(testSecretBox());
}
