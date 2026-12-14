import { ChargeRefund } from '../../domain/models/ChargeRefund';
import { FIXTURE_OWNER_ID } from './ChargeRefund.generated';

/** The generated fixtures put `'sample-amount'` in a Money field, which throws; these set real amounts. */
export function makeRefund(overrides: Partial<ConstructorParameters<typeof ChargeRefund>[0]> = {}): ChargeRefund {
  return new ChargeRefund({
    id: 1,
    chargeId: 1,
    chargeItemId: null,
    amount: '5.00',
    source: 'panel',
    status: 'pending',
    providerReference: null,
    ownerId: FIXTURE_OWNER_ID,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    updatedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  });
}
