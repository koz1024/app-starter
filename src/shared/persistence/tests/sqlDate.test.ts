import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { latestDate, toDateOrNull } from '../sqlDate';

describe('toDateOrNull', () => {
  it('reads the driver’s UTC timestamp string', () => {
    assert.equal(toDateOrNull('2026-10-14 10:30:00')?.toISOString(), '2026-10-14T10:30:00.000Z');
  });

  it('keeps a Date and maps null to null', () => {
    const date = new Date('2026-01-01T00:00:00Z');
    assert.equal(toDateOrNull(date), date);
    assert.equal(toDateOrNull(null), null);
    assert.equal(toDateOrNull(undefined), null);
  });

  it('maps garbage to null rather than an invalid date', () => {
    assert.equal(toDateOrNull('nope'), null);
  });
});

describe('latestDate', () => {
  it('picks the latest and ignores empties', () => {
    const a = new Date('2026-01-01T00:00:00Z');
    const b = new Date('2026-02-01T00:00:00Z');
    assert.equal(latestDate([a, null, b, undefined]), b);
  });

  it('is null when nothing is dated', () => {
    assert.equal(latestDate([null, undefined]), null);
    assert.equal(latestDate([]), null);
  });
});
