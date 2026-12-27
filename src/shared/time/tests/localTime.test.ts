import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dayStart, fromLocalParts, toLocalParts } from '../localTime';

describe('localTime', () => {
  it('reads an instant in a zone', () => {
    assert.deepEqual(toLocalParts(new Date('2026-12-22T19:35:00Z'), 'Asia/Tokyo'), { date: '2026-12-23', time: '04:35' });
  });

  it('treats null and unknown zones as UTC', () => {
    const at = new Date('2026-12-22T19:35:00Z');
    assert.deepEqual(toLocalParts(at, null), { date: '2026-12-22', time: '19:35' });
    assert.deepEqual(toLocalParts(at, 'Not/AZone'), { date: '2026-12-22', time: '19:35' });
  });

  it('builds the instant of a local date and time', () => {
    assert.equal(fromLocalParts('2026-12-23', '04:35', 'Asia/Tokyo').toISOString(), '2026-12-22T19:35:00.000Z');
    assert.equal(fromLocalParts('2026-12-22', '19:35', null).toISOString(), '2026-12-22T19:35:00.000Z');
  });

  it('refuses a malformed date or time', () => {
    assert.throws(() => fromLocalParts('22/12/2026', '19:35', null));
    assert.throws(() => fromLocalParts('2026-12-22', '7pm', null));
  });

  it('round-trips across both clock changes', () => {
    for (const at of ['2026-03-29T00:30:00Z', '2026-03-29T01:30:00Z', '2026-10-24T22:30:00Z', '2026-10-25T03:30:00Z']) {
      const { date, time } = toLocalParts(new Date(at), 'Europe/Berlin');
      assert.equal(fromLocalParts(date, time, 'Europe/Berlin').toISOString(), at.replace('Z', '.000Z'));
    }
  });

  it('a time skipped by the clock moves forward; a repeated one is its first occurrence', () => {
    assert.equal(fromLocalParts('2026-03-29', '02:30', 'Europe/Berlin').toISOString(), '2026-03-29T01:30:00.000Z');
    assert.equal(fromLocalParts('2026-10-25', '02:30', 'Europe/Berlin').toISOString(), '2026-10-25T00:30:00.000Z');
  });

  it('dayStart gives days of 23, 24 and 25 hours', () => {
    const hours = (from: string, to: string) => (dayStart(to, 'Europe/Berlin').getTime() - dayStart(from, 'Europe/Berlin').getTime()) / 3_600_000;
    assert.equal(hours('2026-03-29', '2026-03-30'), 23);
    assert.equal(hours('2026-06-01', '2026-06-02'), 24);
    assert.equal(hours('2026-10-25', '2026-10-26'), 25);
    assert.equal(dayStart('2026-12-22', null).toISOString(), '2026-12-22T00:00:00.000Z');
  });
});
