export interface EmailAttachment {
  fileName: string;
  contentType: string;
  content: Buffer;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text?: string;
  html?: string;
  replyTo?: string;
  /** Extra message headers, such as `List-Unsubscribe`. */
  headers?: Record<string, string>;
  attachments?: EmailAttachment[];
}

export interface EmailSendResult {
  providerMessageId: string;
}

/** `config` is `IntegrationResolver`'s decrypted output: the API key plus the integration's settings, merged flat. */
export interface EmailGateway {
  send(config: Record<string, unknown>, message: EmailMessage): Promise<EmailSendResult>;
  /** Sends a minimal message to `to` — used by the integration's "Test" button. */
  verify(config: Record<string, unknown>, to: string): Promise<void>;
}
