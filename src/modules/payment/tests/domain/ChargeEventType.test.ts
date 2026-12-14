import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ChargeEventType } from '../../domain/valueObjects/ChargeEventType';

describe('ChargeEventType', () => {
  it('accepts refunded', () => {
    assert.equal(ChargeEventType.create('refunded').toString(), 'refunded');
  });

  it('still rejects an unknown type', () => {
    assert.throws(() => ChargeEventType.create('chargeback'), /Invalid charge event type/);
  });
});
