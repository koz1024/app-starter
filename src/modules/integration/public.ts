// The only surface other modules may import from `integration`.
export { IntegrationQuery } from './application/queries/IntegrationQuery';
export type { IntegrationOption } from './application/queries/IntegrationQuery';
export { LlmClient } from './application/services/LlmClient';
export type { LlmCompleteInput, LlmCompleteResult } from './application/services/LlmClient';
export type { LlmMessage, LlmUsage } from './application/gateways/LlmGateway';
export { EmailSender } from './application/services/EmailSender';
export type { SendEmailInput, SendEmailResult } from './application/services/EmailSender';
export type { EmailAttachment } from './application/gateways/EmailGateway';
export { IntegrationNotConfiguredError } from './application/services/IntegrationErrors';
export { ProviderError } from './application/gateways/ProviderError';
export type { IntegrationKind } from './domain/valueObjects/IntegrationKind';
