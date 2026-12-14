const ALLOWED = [
  'created',
  'checkout_started',
  'webhook_received',
  'paid',
  'failed',
  'canceled',
  'refunded',
] as const;

export class ChargeEventType {
  private constructor(private readonly value: (typeof ALLOWED)[number]) {}

  static create(raw: string): ChargeEventType {
    const trimmed = raw.trim();
    if (!(ALLOWED as readonly string[]).includes(trimmed)) {
      throw new Error(`Invalid charge event type: ${raw}`);
    }
    return new ChargeEventType(trimmed as (typeof ALLOWED)[number]);
  }

  static fromExisting(raw: string): ChargeEventType {
    return ChargeEventType.create(raw);
  }

  toString(): string {
    return this.value;
  }
}
