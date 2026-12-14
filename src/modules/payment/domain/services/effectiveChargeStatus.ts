import type { ChargeStatusName } from '../valueObjects/ChargeStatus';

/** Paid if paid, else failed if it ever failed (even if later canceled), else the stored status. */
export function effectiveChargeStatus(stored: string, everFailed: boolean): ChargeStatusName {
  if (stored === 'paid') return 'paid';
  if (stored === 'failed' || everFailed) return 'failed';
  return stored as ChargeStatusName;
}

/** `everFailed: null` means either. */
export interface StatusCriterion { status: ChargeStatusName; everFailed: boolean | null }

/** The stored (status, ever-failed) combinations that count as `effective`; OR them together. */
export function storedCriteriaFor(effective: ChargeStatusName): StatusCriterion[] {
  switch (effective) {
    case 'paid': return [{ status: 'paid', everFailed: null }];
    case 'failed': return [
      { status: 'failed', everFailed: null },
      { status: 'pending', everFailed: true },
      { status: 'canceled', everFailed: true },
    ];
    case 'canceled': return [{ status: 'canceled', everFailed: false }];
    case 'pending': return [{ status: 'pending', everFailed: false }];
  }
}
