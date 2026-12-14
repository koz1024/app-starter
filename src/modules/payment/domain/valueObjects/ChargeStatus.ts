export const CHARGE_STATUSES = ['pending', 'paid', 'failed', 'canceled'] as const;
export type ChargeStatusName = (typeof CHARGE_STATUSES)[number];

export class ChargeStatus {
  private constructor(private readonly value: ChargeStatusName) {}

  static create(raw: string): ChargeStatus {
    const trimmed = raw.trim();
    if (!(CHARGE_STATUSES as readonly string[]).includes(trimmed)) {
      throw new Error(`Invalid charge status: ${raw}`);
    }
    return new ChargeStatus(trimmed as ChargeStatusName);
  }

  static fromExisting(raw: string): ChargeStatus {
    return ChargeStatus.create(raw);
  }

  toString(): string {
    return this.value;
  }

  isPending(): boolean {
    return this.value === 'pending';
  }

  isPaid(): boolean {
    return this.value === 'paid';
  }
}
