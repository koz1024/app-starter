import { localTimeToInstant, offsetAt } from '../time/localTime';
import type { Recurrence } from './jobTypes';

function parseTime(at: string): { hour: number; minute: number } | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(at);
  return m ? { hour: Number(m[1]), minute: Number(m[2]) } : null;
}

export function assertRecurrence(r: Recurrence): void {
  if (r.kind === 'interval') {
    if (!Number.isInteger(r.minutes) || r.minutes <= 0) {
      throw new Error('Interval must be a whole number of minutes above 0');
    }
    return;
  }
  if (!parseTime(r.at)) throw new Error(`Local time must be HH:MM, got "${r.at}"`);
  try {
    offsetAt(0, r.timezone);
  } catch {
    throw new Error(`Unknown timezone "${r.timezone}"`);
  }
}

function localDate(instant: Date, timeZone: string): { year: number; month: number; day: number } {
  const local = new Date(instant.getTime() + offsetAt(instant.getTime(), timeZone));
  return { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate() };
}

function dailyInstant(r: { at: string; timezone: string }, ymd: { year: number; month: number; day: number }, dayShift: number): Date {
  const t = parseTime(r.at)!;
  // Calendar arithmetic on the local date, done in UTC so it can't be affected by clock changes.
  const d = new Date(Date.UTC(ymd.year, ymd.month - 1, ymd.day + dayShift));
  return localTimeToInstant(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), t.hour, t.minute, r.timezone);
}

/** The next planned time strictly after `after`. */
export function nextRun(r: Recurrence, after: Date): Date {
  if (r.kind === 'interval') return new Date(after.getTime() + r.minutes * 60_000);
  const ymd = localDate(after, r.timezone);
  for (let shift = 0; shift < 4; shift++) {
    const candidate = dailyInstant(r, ymd, shift);
    if (candidate.getTime() > after.getTime()) return candidate;
  }
  throw new Error('Could not find the next run'); // unreachable: one of the next days is later
}

/** The most recent planned time at or before `now`, never earlier than `from` (the schedule's `nextRunAt`). */
export function latestDue(r: Recurrence, from: Date, now: Date): Date {
  if (r.kind === 'interval') {
    const step = r.minutes * 60_000;
    const n = Math.floor((now.getTime() - from.getTime()) / step);
    return new Date(from.getTime() + Math.max(n, 0) * step);
  }
  const ymd = localDate(now, r.timezone);
  for (let shift = 0; shift >= -2; shift--) {
    const candidate = dailyInstant(r, ymd, shift);
    if (candidate.getTime() <= now.getTime()) {
      return candidate.getTime() < from.getTime() ? from : candidate;
    }
  }
  return from;
}
