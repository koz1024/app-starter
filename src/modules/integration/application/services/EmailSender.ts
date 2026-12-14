import { Injectable } from '@nestjs/common';
import { IntegrationResolver } from './IntegrationResolver';
import { emailGatewayFor } from '../gateways/gatewayFactories';
import type { EmailAttachment } from '../gateways/EmailGateway';

export interface SendEmailInput {
  ownerId: number;
  integrationId?: number;
  to: string;
  subject: string;
  text?: string;
  html?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  attachments?: EmailAttachment[];
}

export interface SendEmailResult {
  providerMessageId: string;
}

/**
 * Sends an email for any module (exported through `public.ts`). Resolves the caller's chosen (or default, or
 * platform) integration through `IntegrationResolver`, then calls its gateway.
 */
@Injectable()
export class EmailSender {
  constructor(private readonly resolver: IntegrationResolver) {}

  async send(input: SendEmailInput): Promise<SendEmailResult> {
    const resolved = await this.resolver.resolve(input.ownerId, 'email', input.integrationId);
    return emailGatewayFor(resolved.type).send(resolved.config, {
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
      replyTo: input.replyTo,
      headers: input.headers,
      attachments: input.attachments,
    });
  }
}
