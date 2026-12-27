import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { assertRecurrence, latestDue, nextRun } from '../recurrence';
import { localTimeToInstant } from '../../time/localTime';
import type { Recurrence } from '../jobTypes';

const iso = (d: Date) => d.toISOString();
const daily = (at: string, timezone: string): Recurrence => ({ kind: 'daily', at, timezone });

describe('localTimeToInstant', () => {
  it('Prague: a missing time shifts forward by the gap (2027-03-28 02:30 -> 03:30 local = 01:30Z)', () => {
    assert.equal(iso(localTimeToInstant(2027, 3, 28, 2, 30, 'Europe/Prague')), '2027-03-28T01:30:00.000Z');
  });

  it('Prague: a repeated time gives the first occurrence (2027-10-31 02:30 -> 00:30Z)', () => {
    assert.equal(iso(localTimeToInstant(2027, 10, 31, 2, 30, 'Europe/Prague')), '2027-10-31T00:30:00.000Z');
  });

  it('Prague: an ordinary day uses the normal offset', () => {
    assert.equal(iso(localTimeToInstant(2027, 7, 1, 9, 0, 'Europe/Prague')), '2027-07-01T07:00:00.000Z');
    assert.equal(iso(localTimeToInstant(2027, 1, 1, 9, 0, 'Europe/Prague')), '2027-01-01T08:00:00.000Z');
  });

  it('New York: gap and repeat', () => {
    // 2027-03-14 02:30 does not exist: EST -5 until 02:00, then 03:00 EDT -> shifted to 03:30 EDT = 07:30Z
    assert.equal(iso(localTimeToInstant(2027, 3, 14, 2, 30, 'America/New_York')), '2027-03-14T07:30:00.000Z');
    // 2027-11-07 01:30 happens twice: first is EDT (-4) = 05:30Z
    assert.equal(iso(localTimeToInstant(2027, 11, 7, 1, 30, 'America/New_York')), '2027-11-07T05:30:00.000Z');
  });

  it('Santiago: a gap at midnight shifts forward', () => {
    // 2027-09-05 00:00 is skipped (clocks go 23:59 -> 01:00)
    const got = localTimeToInstant(2027, 9, 5, 0, 0, 'America/Santiago');
    const back = new Date(got.getTime());
    // the result must be 01:00 local: -03 after the change, so 04:00Z
    assert.equal(iso(back), '2027-09-05T04:00:00.000Z');
  });

  it('Lord Howe: 30-minute change', () => {
    // 2027-10-03 02:15 is skipped (02:00 -> 02:30 local, +10:30 -> +11); shifts forward by 30 min to 02:45 (+11) = 15:45Z on the 2nd
    assert.equal(iso(localTimeToInstant(2027, 10, 3, 2, 15, 'Australia/Lord_Howe')), '2027-10-02T15:45:00.000Z');
  });
});

describe('nextRun', () => {
  it('interval: adds the minutes', () => {
    assert.equal(iso(nextRun({ kind: 'interval', minutes: 15 }, new Date('2027-01-01T10:00:00Z'))), '2027-01-01T10:15:00.000Z');
  });

  it('daily: later today when the time has not passed', () => {
    const got = nextRun(daily('09:00', 'Europe/Prague'), new Date('2027-07-01T05:00:00Z'));
    assert.equal(iso(got), '2027-07-01T07:00:00.000Z');
  });

  it('daily: the following day when the time is exactly now or past', () => {
    const got = nextRun(daily('09:00', 'Europe/Prague'), new Date('2027-07-01T07:00:00Z'));
    assert.equal(iso(got), '2027-07-02T07:00:00.000Z');
  });

  it('daily: runs once on the repeated-hour day, then the next day', () => {
    const r = daily('02:30', 'Europe/Prague');
    const first = nextRun(r, new Date('2027-10-30T12:00:00Z'));
    assert.equal(iso(first), '2027-10-31T00:30:00.000Z');
    // after the first occurrence, the repeated 02:30 (01:30Z) must not run again
    assert.equal(iso(nextRun(r, first)), '2027-11-01T01:30:00.000Z');
  });

  it('daily: the gap day runs shifted, then the next day at the normal time', () => {
    const r = daily('02:30', 'Europe/Prague');
    const gap = nextRun(r, new Date('2027-03-27T12:00:00Z'));
    assert.equal(iso(gap), '2027-03-28T01:30:00.000Z');
    assert.equal(iso(nextRun(r, gap)), '2027-03-29T00:30:00.000Z');
  });
});

describe('latestDue', () => {
  it('daily: several missed days give the most recent planned time', () => {
    const r = daily('09:00', 'Europe/Prague');
    const got = latestDue(r, new Date('2027-07-01T07:00:00Z'), new Date('2027-07-05T12:00:00Z'));
    assert.equal(iso(got), '2027-07-05T07:00:00.000Z');
  });

  it('daily: the due time itself when now is just past it', () => {
    const r = daily('09:00', 'Europe/Prague');
    const got = latestDue(r, new Date('2027-07-01T07:00:00Z'), new Date('2027-07-01T07:00:05Z'));
    assert.equal(iso(got), '2027-07-01T07:00:00.000Z');
  });

  it('daily: never earlier than `from`', () => {
    const r = daily('09:00', 'Europe/Prague');
    const from = new Date('2027-07-01T07:00:00Z');
    assert.equal(iso(latestDue(r, from, new Date('2027-07-01T07:00:00Z'))), iso(from));
  });

  it('interval: the most recent missed step', () => {
    const r: Recurrence = { kind: 'interval', minutes: 10 };
    const got = latestDue(r, new Date('2027-01-01T10:00:00Z'), new Date('2027-01-01T11:25:00Z'));
    assert.equal(iso(got), '2027-01-01T11:20:00.000Z');
  });

  it('interval: `from` when exactly due', () => {
    const r: Recurrence = { kind: 'interval', minutes: 10 };
    const from = new Date('2027-01-01T10:00:00Z');
    assert.equal(iso(latestDue(r, from, from)), iso(from));
  });
});

describe('assertRecurrence', () => {
  it('accepts valid recurrences', () => {
    assertRecurrence({ kind: 'interval', minutes: 5 });
    assertRecurrence(daily('00:00', 'UTC'));
    assertRecurrence(daily('23:59', 'Europe/Prague'));
  });

  it('rejects a bad interval', () => {
    for (const minutes of [0, -1, 1.5, NaN]) {
      assert.throws(() => assertRecurrence({ kind: 'interval', minutes }), /Interval must be a whole number of minutes above 0/);
    }
  });

  it('rejects a bad local time', () => {
    for (const at of ['9:00', '24:00', '12:60', 'noon', '']) {
      assert.throws(() => assertRecurrence(daily(at, 'UTC')), new RegExp(`Local time must be HH:MM, got "${at}"`));
    }
  });

  it('rejects an unknown timezone', () => {
    assert.throws(() => assertRecurrence(daily('09:00', 'Mars/Olympus')), /Unknown timezone "Mars\/Olympus"/);
  });
});
