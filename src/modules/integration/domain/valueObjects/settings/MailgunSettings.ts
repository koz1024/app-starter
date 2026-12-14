import { parseJsonObject, requireString, optionalString, requireOneOf } from './shared';

const REGIONS = ['us', 'eu'] as const;
export type MailgunRegion = (typeof REGIONS)[number];

/** Non-secret settings for a `Mailgun` integration. The API key is sealed separately (`Integration.secret`). */
export class MailgunSettings {
  private constructor(
    readonly domain: string,
    readonly region: MailgunRegion,
    readonly fromEmail: string,
    readonly fromName: string | undefined,
  ) {}

  static parse(raw: string): MailgunSettings {
    const obj = parseJsonObject(raw, 'Mailgun settings');
    return new MailgunSettings(
      requireString(obj, 'domain'),
      requireOneOf(obj, 'region', REGIONS),
      requireString(obj, 'fromEmail'),
      optionalString(obj, 'fromName'),
    );
  }
}
