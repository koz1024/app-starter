export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmCompletionRequest {
  model: string;
  messages: LlmMessage[];
  maxTokens?: number;
  temperature?: number;
  /** Aborts the request after this long; the gateway's own default (`LLM_TIMEOUT_MS`) applies when unset. */
  timeoutMs?: number;
}

export interface LlmUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface LlmCompletionResult {
  text: string;
  model: string;
  usage?: LlmUsage;
}

/** `config` is `IntegrationResolver`'s decrypted output: the API key plus the integration's settings, merged flat. */
export interface LlmGateway {
  complete(config: Record<string, unknown>, request: LlmCompletionRequest): Promise<LlmCompletionResult>;
  /** A cheap authenticated call for the integration's "Test" button — resolves iff the key is valid. */
  verify(config: Record<string, unknown>): Promise<void>;
}
