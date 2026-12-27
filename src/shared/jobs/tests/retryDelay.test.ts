import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MAX_ATTEMPTS, RETRY_DELAYS_S, retryDelayMs } from '../retryDelay';

describe('retryDelay', () => {
  it('gives 30 s, 2 min, 15 min, 1 h, 4 h, 7 h, 9 h after tries 1 to 7', () => {
    const got = [1, 2, 3, 4, 5, 6, 7].map(retryDelayMs);
    assert.deepEqual(got, [30, 120, 900, 3600, 14400, 25200, 32400].map((s) => s * 1000));
  });

  it('allows 8 tries by default, one more than there are delays', () => {
    assert.equal(DEFAULT_MAX_ATTEMPTS, 8);
    assert.equal(RETRY_DELAYS_S.length, DEFAULT_MAX_ATTEMPTS - 1);
  });

  it('repeats the last delay for types with a higher limit', () => {
    assert.equal(retryDelayMs(8), 32400_000);
    assert.equal(retryDelayMs(20), 32400_000);
  });

  it('totals under 24 hours, so a daily schedule finishes its tries before the next run', () => {
    const total = RETRY_DELAYS_S.reduce((a, b) => a + b, 0);
    assert.equal(total, 21 * 3600 + 17 * 60 + 30);
    assert.ok(total < 24 * 3600);
  });
});
