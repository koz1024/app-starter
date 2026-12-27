import type { EmailGateway, EmailMessage, EmailSendResult } from './EmailGateway';
import { readString, optionalString } from './readConfig';
import { appName } from '../../../../shared/ui/appIdentity';
import { ProviderError } from './ProviderError';

interface MailgunErrorBody {
  message?: string;
}

interface MailgunSendBody {
  id?: string;
}

function baseUrl(config: Record<string, unknown>): string {
  const region = optionalString(config, 'region');
  return region === 'eu' ? 'https://api.eu.mailgun.net' : 'https://api.mailgun.net';
}

function fromHeader(config: Record<string, unknown>): string {
  const email = readString(config, 'fromEmail');
  const name = optionalString(config, 'fromName');
  return name ? `${name} <${email}>` : email;
}

function basicAuth(apiKey: string): string {
  return `Basic ${Buffer.from(`api:${apiKey}`).toString('base64')}`;
}

async function mapErrorResponse(res: Response): Promise<ProviderError> {
  let message = `Mailgun request failed (${res.status})`;
  try {
    const body = (await res.json()) as MailgunErrorBody;
    if (body.message) message = body.message;
  } catch {
    // Body wasn't JSON — keep the status-based message.
  }
  if (res.status === 401) return new ProviderError(`Mailgun rejected the API key or domain: ${message}`, res.status);
  if (res.status === 429) return new ProviderError(`Mailgun rate limit hit: ${message}`, res.status);
  return new ProviderError(message, res.status);
}

export class MailgunGateway implements EmailGateway {
  async send(config: Record<string, unknown>, message: EmailMessage): Promise<EmailSendResult> {
    const apiKey = readString(config, 'apiKey');
    const domain = readString(config, 'domain');

    const form = new FormData();
    form.set('from', fromHeader(config));
    form.set('to', message.to);
    form.set('subject', message.subject);
    if (message.text !== undefined) form.set('text', message.text);
    if (message.html !== undefined) form.set('html', message.html);
    if (message.replyTo !== undefined) form.set('h:Reply-To', message.replyTo);
    for (const [name, value] of Object.entries(message.headers ?? {})) form.set(`h:${name}`, value);
    for (const attachment of message.attachments ?? []) {
      // `Uint8Array.from` copies into a fresh, plain ArrayBuffer — `Buffer`'s own `.buffer` is
      // typed as `ArrayBufferLike` (it can back onto a SharedArrayBuffer), which `BlobPart` rejects.
      form.append('attachment', new Blob([Uint8Array.from(attachment.content)], { type: attachment.contentType }), attachment.fileName);
    }

    const res = await fetch(`${baseUrl(config)}/v3/${domain}/messages`, {
      method: 'POST',
      headers: { Authorization: basicAuth(apiKey) },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw await mapErrorResponse(res);

    const body = (await res.json()) as MailgunSendBody;
    if (!body.id) throw new Error('Mailgun did not return a message id');
    return { providerMessageId: body.id };
  }

  async verify(config: Record<string, unknown>, to: string): Promise<void> {
    await this.send(config, {
      to,
      subject: `${appName()}: test email`,
      text: 'This is a test email confirming your Mailgun integration is working.',
    });
  }
}
