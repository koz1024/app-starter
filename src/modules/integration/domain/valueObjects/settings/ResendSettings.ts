import { parseJsonObject, requireString, optionalString } from './shared';

/** Non-secret settings for a `Resend` integration. The API key is sealed separately (`Integration.secret`). */
export class ResendSettings {
  private constructor(
    readonly fromEmail: string,
    readonly fromName: string | undefined,
  ) {}

  static parse(raw: string): ResendSettings {
    const obj = parseJsonObject(raw, 'Resend settings');
    return new ResendSettings(requireString(obj, 'fromEmail'), optionalString(obj, 'fromName'));
  }
}
