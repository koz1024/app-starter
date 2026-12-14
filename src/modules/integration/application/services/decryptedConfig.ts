import type { Integration } from '../../domain/models/Integration';
import type { SecretBox } from '../../../../shared/crypto/SecretBox';

/** Decrypts `integration.secret` and merges it with its settings into one flat config for a gateway. */
export function decryptedConfig(integration: Integration, secretBox: SecretBox): Record<string, unknown> {
  const apiKey = secretBox.open(integration.secret);
  const settings = integration.settings.toJSON();
  const settingsObj = settings && typeof settings === 'object' && !Array.isArray(settings)
    ? settings as Record<string, unknown>
    : {};
  return { apiKey, ...settingsObj };
}
