import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, calendarDateLabel, isCalendarDate, mondayOf, shortDateLabel, todayIn, weekdayDateLabel } from '../calendarDate';

describe('todayIn', () => {
  const instant = new Date('2026-12-21T23:30:00Z');

  it('is the next day east of UTC', () => {
    assert.equal(todayIn('Asia/Tokyo', instant), '2026-12-22');
  });

  it('is the previous day west of UTC', () => {
    assert.equal(todayIn('America/Los_Angeles', new Date('2026-12-21T03:00:00Z')), '2026-12-20');
  });

  it('is the UTC day for UTC', () => {
    assert.equal(todayIn('UTC', instant), '2026-12-21');
  });

  it('treats null and unknown zones as UTC', () => {
    assert.equal(todayIn(null, instant), '2026-12-21');
    assert.equal(todayIn('Not/AZone', instant), '2026-12-21');
    assert.equal(todayIn('+05:30', instant), '2026-12-21');
  });

  it('defaults to the current time', () => {
    assert.match(todayIn('UTC'), /^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('calendarDateLabel', () => {
  it('formats a date as Mon D, YYYY', () => {
    assert.equal(calendarDateLabel('2026-12-24'), 'Dec 24, 2026');
    assert.equal(calendarDateLabel('2026-01-05'), 'Jan 5, 2026');
  });

  it('returns input that is not a date unchanged', () => {
    assert.equal(calendarDateLabel('soon'), 'soon');
    assert.equal(calendarDateLabel('2026-13-01'), '2026-13-01');
  });
});

describe('calendar arithmetic and labels', () => {
  it('isCalendarDate accepts only real dates', () => {
    assert.equal(isCalendarDate('2028-02-29'), true);
    assert.equal(isCalendarDate('2026-02-30'), false);
    assert.equal(isCalendarDate('2026-2-3'), false);
    assert.equal(isCalendarDate(20261221), false);
    assert.equal(isCalendarDate(undefined), false);
  });

  it('addDays crosses months and years, both ways', () => {
    assert.equal(addDays('2026-12-28', 6), '2027-01-03');
    assert.equal(addDays('2026-01-01', -1), '2025-12-31');
  });

  it('mondayOf: a Sunday belongs to the week before, a Monday to itself', () => {
    assert.equal(mondayOf('2026-12-20'), '2026-12-14'); // Sunday
    assert.equal(mondayOf('2026-12-21'), '2026-12-21'); // Monday
    assert.equal(mondayOf('2026-12-23'), '2026-12-21');
  });

  it('labels', () => {
    assert.equal(weekdayDateLabel('2026-12-21'), 'Mon, Dec 21, 2026');
    assert.equal(shortDateLabel('2026-12-21'), 'Dec 21');
    assert.equal(shortDateLabel('nope'), 'nope');
  });
});
