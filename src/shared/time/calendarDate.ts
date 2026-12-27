import { usableZone } from './usableZone';

/** Dates without a time of day: `YYYY-MM-DD` strings that mean the same day in every timezone. */

/** Today's date in the given IANA zone as `YYYY-MM-DD`; a missing or unknown zone means UTC. */
export function todayIn(timezone: string | null, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: usableZone(timezone),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-12-24` becomes `Dec 24, 2026`, the same in every timezone. Anything else is returned as is. */
export function calendarDateLabel(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return date;
  const month = MONTHS[Number(m[2]) - 1];
  if (!month) return date;
  return `${month} ${Number(m[3])}, ${m[1]}`;
}

/** True for a real calendar date written `YYYY-MM-DD`. */
export function isCalendarDate(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [y, m, d] = raw.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** The calendar day `n` days after `date` (`YYYY-MM-DD`), or before it for a negative number. */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The Monday of the week that holds `date` (a Sunday belongs to the week before). */
export function mondayOf(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return addDays(date, -((weekday + 6) % 7));
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** `2026-12-21` becomes `Mon, Dec 21, 2026`. Anything else is returned as is. */
export function weekdayDateLabel(date: string): string {
  if (!isCalendarDate(date)) return date;
  const [y, m, d] = date.split('-').map(Number);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${calendarDateLabel(date)}`;
}

/** `2026-12-21` becomes `Dec 21`. Anything else is returned as is. */
export function shortDateLabel(date: string): string {
  if (!isCalendarDate(date)) return date;
  return `${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8, 10))}`;
}
