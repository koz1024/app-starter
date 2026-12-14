/**
 * A non-2xx response from a vendor API (OpenRouter/Resend/Mailgun), thrown by each
 * gateway's `mapErrorResponse`. `retryable` tells a caller such as a queue worker whether trying again later is worth it, without it having to know
 * anything about HTTP status codes or which vendor was involved.
 */
export class ProviderError extends Error {
  readonly status: number;
  readonly retryable: boolean;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
    this.retryable = status >= 500 || status === 429 || status === 408;
  }
}
