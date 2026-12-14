/** Small readers for a decrypted `IntegrationResolver` config blob (apiKey + settings, merged flat). */

export function readString(config: Record<string, unknown>, key: string): string {
  const value = config[key];
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Missing or invalid "${key}"`);
  }
  return value.trim();
}

export function optionalString(config: Record<string, unknown>, key: string): string | undefined {
  const value = config[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** The app's name as vendors see it (OpenRouter attribution, test-email subjects): `APP_NAME`, else "App". */
export function appName(): string {
  return process.env.APP_NAME?.trim() || 'App';
}
