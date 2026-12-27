import type { EmailGateway, EmailMessage, EmailSendResult } from './EmailGateway';
import { readString, optionalString } from './readConfig';
import { appName } from '../../../../shared/ui/appIdentity';
import { ProviderError } from './ProviderError';

const BASE_URL = 'https://api.resend.com';

interface ResendErrorBody {
  message?: string;
  name?: string;
}

interface ResendSendBody {
  id?: string;
}

function fromHeader(config: Record<string, unknown>): string {
  const email = readString(config, 'fromEmail');
  const name = optionalString(config, 'fromName');
  return name ? `${name} <${email}>` : email;
}

async function mapErrorResponse(res: Response): Promise<ProviderError> {
  let message = `Resend request failed (${res.status})`;
  try {
    const body = (await res.json()) as ResendErrorBody;
    if (body.message) message = body.message;
  } catch {
    // Body wasn't JSON — keep the status-based message.
  }
  if (res.status === 401 || res.status === 403) return new ProviderError(`Resend rejected the API key: ${message}`, res.status);
  if (res.status === 429) return new ProviderError(`Resend rate limit hit: ${message}`, res.status);
  return new ProviderError(message, res.status);
}

export class ResendGateway implements EmailGateway {
  async send(config: Record<string, unknown>, message: EmailMessage): Promise<EmailSendResult> {
    const apiKey = readString(config, 'apiKey');
    const res = await fetch(`${BASE_URL}/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromHeader(config),
        to: [message.to],
        subject: message.subject,
        ...(message.text !== undefined ? { text: message.text } : {}),
        ...(message.html !== undefined ? { html: message.html } : {}),
        ...(message.replyTo !== undefined ? { reply_to: message.replyTo } : {}),
        ...(message.headers && Object.keys(message.headers).length ? { headers: message.headers } : {}),
        ...(message.attachments?.length
          ? {
            attachments: message.attachments.map((a) => ({
              filename: a.fileName,
              content: a.content.toString('base64'),
            })),
          }
          : {}),
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw await mapErrorResponse(res);

    const body = (await res.json()) as ResendSendBody;
    if (!body.id) throw new Error('Resend did not return a message id');
    return { providerMessageId: body.id };
  }

  async verify(config: Record<string, unknown>, to: string): Promise<void> {
    await this.send(config, {
      to,
      subject: `${appName()}: test email`,
      text: 'This is a test email confirming your Resend integration is working.',
    });
  }
}
