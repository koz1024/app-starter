import { parseJsonObject, optionalString } from './shared';

/** Non-secret settings for an `OpenRouter` integration. The API key is sealed separately (`Integration.secret`). */
export class OpenRouterSettings {
  private constructor(readonly defaultModel: string | undefined) {}

  static parse(raw: string): OpenRouterSettings {
    const obj = parseJsonObject(raw, 'OpenRouter settings');
    return new OpenRouterSettings(optionalString(obj, 'defaultModel'));
  }
}
