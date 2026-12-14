import type { LlmGateway } from './LlmGateway';
import type { EmailGateway } from './EmailGateway';
import { OpenRouterGateway } from './OpenRouterGateway';
import { ResendGateway } from './ResendGateway';
import { MailgunGateway } from './MailgunGateway';

export function llmGatewayFor(type: string): LlmGateway {
  switch (type) {
    case 'OpenRouter': return new OpenRouterGateway();
    default: throw new Error(`No LLM gateway for integration type: ${type}`);
  }
}

export function emailGatewayFor(type: string): EmailGateway {
  switch (type) {
    case 'Resend': return new ResendGateway();
    case 'Mailgun': return new MailgunGateway();
    default: throw new Error(`No email gateway for integration type: ${type}`);
  }
}
