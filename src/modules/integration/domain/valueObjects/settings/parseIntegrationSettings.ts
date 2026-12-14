import { IntegrationType } from '../IntegrationType';
import { OpenRouterSettings } from './OpenRouterSettings';
import { ResendSettings } from './ResendSettings';
import { MailgunSettings } from './MailgunSettings';

export type IntegrationSettings = OpenRouterSettings | ResendSettings | MailgunSettings;

/** Parses (and validates) a stored `settings` JSON blob against the shape its `type` requires. */
export function parseIntegrationSettings(type: IntegrationType, raw: string): IntegrationSettings {
  switch (type.toString()) {
    case 'OpenRouter': return OpenRouterSettings.parse(raw);
    case 'Resend': return ResendSettings.parse(raw);
    case 'Mailgun': return MailgunSettings.parse(raw);
    default: throw new Error(`No settings parser for integration type: ${type.toString()}`);
  }
}
