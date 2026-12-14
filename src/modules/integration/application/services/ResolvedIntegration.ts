/** What `IntegrationResolver.resolve()` hands a gateway — never touched directly by a caller. */
export interface ResolvedIntegration {
  source: 'owner' | 'platform';
  integrationId: number | null;
  type: string;
  /** Decrypted API key merged flat with the integration's settings — ready for a gateway call. */
  config: Record<string, unknown>;
}
