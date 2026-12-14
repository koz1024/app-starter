import { BadRequestException, Injectable } from '@nestjs/common';
import { IntegrationResolver } from './IntegrationResolver';
import { llmGatewayFor } from '../gateways/gatewayFactories';
import type { LlmMessage, LlmUsage } from '../gateways/LlmGateway';

export interface LlmCompleteInput {
  ownerId: number;
  integrationId?: number;
  /** Falls back to the integration's `defaultModel` setting; a 400 if neither is set. */
  model?: string;
  messages: LlmMessage[];
  maxTokens?: number;
  temperature?: number;
  /** Gives up on the provider after this long, instead of the gateway's default timeout. */
  timeoutMs?: number;
}

export interface LlmCompleteResult {
  text: string;
  model: string;
  /** Token counts, when the provider returned them. */
  usage?: LlmUsage;
}

/**
 * Text generation for any module (exported through `public.ts`). Resolves the caller's chosen (or default, or platform) integration
 * through `IntegrationResolver`, then calls that integration's gateway.
 */
@Injectable()
export class LlmClient {
  constructor(private readonly resolver: IntegrationResolver) {}

  async complete(input: LlmCompleteInput): Promise<LlmCompleteResult> {
    const resolved = await this.resolver.resolve(input.ownerId, 'llm', input.integrationId);
    const defaultModel = resolved.config.defaultModel;
    const model = input.model ?? (typeof defaultModel === 'string' ? defaultModel : undefined);
    if (!model) throw new BadRequestException('No model given, and the integration has no default model set');

    const result = await llmGatewayFor(resolved.type).complete(resolved.config, {
      model,
      messages: input.messages,
      maxTokens: input.maxTokens,
      temperature: input.temperature,
      timeoutMs: input.timeoutMs,
    });
    return { text: result.text, model: result.model, usage: result.usage };
  }
}
