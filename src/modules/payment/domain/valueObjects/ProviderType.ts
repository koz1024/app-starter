const ALLOWED = ['Stripe'] as const;

export class ProviderType {
  private constructor(private readonly value: (typeof ALLOWED)[number]) {}

  static create(raw: string): ProviderType {
    const trimmed = raw.trim();
    if (!(ALLOWED as readonly string[]).includes(trimmed)) {
      throw new Error(`Invalid provider type: ${raw}`);
    }
    return new ProviderType(trimmed as (typeof ALLOWED)[number]);
  }

  static fromExisting(raw: string): ProviderType {
    return ProviderType.create(raw);
  }

  toString(): string {
    return this.value;
  }

  isStripe(): boolean {
    return this.value === 'Stripe';
  }
}
