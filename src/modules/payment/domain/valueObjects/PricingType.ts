const ALLOWED = ['REGULAR', 'COUNTDOWN', 'EXPIRING'] as const;

export class PricingType {
  private constructor(private readonly value: (typeof ALLOWED)[number]) {}

  static create(raw: string): PricingType {
    const trimmed = raw.trim();
    if (!(ALLOWED as readonly string[]).includes(trimmed)) {
      throw new Error(`Invalid pricing type: ${raw}`);
    }
    return new PricingType(trimmed as (typeof ALLOWED)[number]);
  }

  static fromExisting(raw: string): PricingType {
    return PricingType.create(raw);
  }

  toString(): string {
    return this.value;
  }

  isRegular(): boolean {
    return this.value === 'REGULAR';
  }

  isCountdown(): boolean {
    return this.value === 'COUNTDOWN';
  }

  isExpiring(): boolean {
    return this.value === 'EXPIRING';
  }
}
