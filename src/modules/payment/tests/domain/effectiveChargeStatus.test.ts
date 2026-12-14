import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { effectiveChargeStatus, storedCriteriaFor } from '../../domain/services/effectiveChargeStatus';

describe('effectiveChargeStatus', () => {
  it('paid stays paid', () => {
    assert.equal(effectiveChargeStatus('paid', true), 'paid');
    assert.equal(effectiveChargeStatus('paid', false), 'paid');
  });

  it('a charge that ever failed counts as failed even if later canceled or still pending', () => {
    assert.equal(effectiveChargeStatus('canceled', true), 'failed');
    assert.equal(effectiveChargeStatus('pending', true), 'failed');
    assert.equal(effectiveChargeStatus('failed', false), 'failed');
  });

  it('otherwise keeps the stored status', () => {
    assert.equal(effectiveChargeStatus('canceled', false), 'canceled');
    assert.equal(effectiveChargeStatus('pending', false), 'pending');
  });

  it('storedCriteriaFor lists the stored combinations of each effective status', () => {
    assert.deepEqual(storedCriteriaFor('paid'), [{ status: 'paid', everFailed: null }]);
    assert.deepEqual(storedCriteriaFor('failed'), [
      { status: 'failed', everFailed: null },
      { status: 'pending', everFailed: true },
      { status: 'canceled', everFailed: true },
    ]);
    assert.deepEqual(storedCriteriaFor('canceled'), [{ status: 'canceled', everFailed: false }]);
    assert.deepEqual(storedCriteriaFor('pending'), [{ status: 'pending', everFailed: false }]);
  });

  it('every (stored, everFailed) pair matches exactly the criteria of its effective status', () => {
    for (const status of ['pending', 'paid', 'failed', 'canceled'] as const) {
      for (const everFailed of [true, false]) {
        const eff = effectiveChargeStatus(status, everFailed);
        const matches = (['pending', 'paid', 'failed', 'canceled'] as const).filter((e) =>
          storedCriteriaFor(e).some((c) => c.status === status && (c.everFailed === null || c.everFailed === everFailed)));
        assert.deepEqual(matches, [eff]);
      }
    }
  });
});
