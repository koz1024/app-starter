import type { LlmCompletionRequest, LlmCompletionResult, LlmGateway } from './LlmGateway';
import { readString } from './readConfig';
import { appName } from '../../../../shared/ui/appIdentity';
import { ProviderError } from './ProviderError';

const BASE_URL = 'https://openrouter.ai/api/v1';

interface OpenRouterErrorBody {
  error?: { message?: string; code?: number | string };
}

interface OpenRouterCompletionBody {
  choices?: { message?: { content?: string } }[];
  model?: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}

function timeoutMs(): number {
  return Number(process.env.LLM_TIMEOUT_MS ?? 60_000);
}

/** Attribution headers OpenRouter uses for its public leaderboard and (per their docs) higher free-tier limits. */
function attributionHeaders(): Record<string, string> {
  const base = process.env.PUBLIC_BASE_URL;
  return {
    ...(base ? { 'HTTP-Referer': base } : {}),
    'X-Title': appName(),
  };
}

async function mapErrorResponse(res: Response): Promise<ProviderError> {
  let message = `OpenRouter request failed (${res.status})`;
  try {
    const body = (await res.json()) as OpenRouterErrorBody;
    if (body.error?.message) message = body.error.message;
  } catch {
    // Body wasn't JSON — keep the status-based message.
  }
  if (res.status === 401) return new ProviderError(`OpenRouter rejected the API key: ${message}`, res.status);
  if (res.status === 402) return new ProviderError(`OpenRouter account is out of credits: ${message}`, res.status);
  if (res.status === 429) return new ProviderError(`OpenRouter rate limit hit: ${message}`, res.status);
  return new ProviderError(message, res.status);
}

export class OpenRouterGateway implements LlmGateway {
  async complete(config: Record<string, unknown>, request: LlmCompletionRequest): Promise<LlmCompletionResult> {
    const apiKey = readString(config, 'apiKey');
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...attributionHeaders(),
      },
      body: JSON.stringify({
        model: request.model,
        messages: request.messages,
        ...(request.maxTokens !== undefined ? { max_tokens: request.maxTokens } : {}),
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
      }),
      signal: AbortSignal.timeout(request.timeoutMs ?? timeoutMs()),
    });
    if (!res.ok) throw await mapErrorResponse(res);

    const body = (await res.json()) as OpenRouterCompletionBody;
    const text = body.choices?.[0]?.message?.content;
    if (typeof text !== 'string') throw new Error('OpenRouter response had no message content');

    return {
      text,
      model: body.model ?? request.model,
      usage: body.usage
        ? {
          promptTokens: body.usage.prompt_tokens,
          completionTokens: body.usage.completion_tokens,
          totalTokens: body.usage.total_tokens,
        }
        : undefined,
    };
  }

  async verify(config: Record<string, unknown>): Promise<void> {
    const apiKey = readString(config, 'apiKey');
    // GET /auth/key: OpenRouter's cheapest authenticated call, returns key
    // metadata (limit/usage) without spending a completion — perfect for a
    // "Test" button.
    const res = await fetch(`${BASE_URL}/auth/key`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw await mapErrorResponse(res);
  }
}
