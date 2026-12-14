const PATTERN = /^\d+\.\d{2}$/;

export class Money {
  private constructor(private readonly raw: string) {}

  static create(raw: string): Money {
    const trimmed = raw.trim();
    if (!PATTERN.test(trimmed)) {
      throw new Error(`Invalid money amount: ${raw}`);
    }
    return new Money(trimmed);
  }

  static fromExisting(raw: string): Money {
    return Money.create(raw);
  }

  static fromCents(cents: number): Money {
    if (!Number.isInteger(cents) || cents < 0) {
      throw new Error(`Invalid cents amount: ${cents}`);
    }
    const dollars = Math.floor(cents / 100);
    const remainder = cents % 100;
    return new Money(`${dollars}.${remainder.toString().padStart(2, '0')}`);
  }

  toCents(): number {
    const [dollars, cents] = this.raw.split('.');
    return parseInt(dollars, 10) * 100 + parseInt(cents, 10);
  }

  toString(): string {
    return this.raw;
  }
}
