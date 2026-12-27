import { usableZone } from './usableZone';

const DAY_MS = 86_400_000;
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** The zone's offset from UTC at an instant, in ms. Throws for an unknown zone. */
export function offsetAt(instantMs: number, timeZone: string): number {
  const p: Record<string, number> = {};
  for (const part of formatter(timeZone).formatToParts(new Date(instantMs))) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instantMs / 1000) * 1000;
}

/**
 * The instant of a local wall time. A missing time (clock gap) shifts forward by the gap;
 * a repeated time gives the first occurrence. Throws for an unknown zone.
 */
export function localTimeToInstant(
  year: number, month: number, day: number, hour: number, minute: number, timeZone: string,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const b = offsetAt(guess - DAY_MS, timeZone);
  const a = offsetAt(guess + DAY_MS, timeZone);
  if (offsetAt(guess - b, timeZone) === b) return new Date(guess - b);
  if (offsetAt(guess - a, timeZone) === a) return new Date(guess - a);
  return new Date(guess - b);
}

/** The date (`YYYY-MM-DD`) and time (`HH:MM`) an instant has in a zone; a missing or unknown zone means UTC. */
export function toLocalParts(at: Date, timezone: string | null): { date: string; time: string } {
  const local = new Date(at.getTime() + offsetAt(at.getTime(), usableZone(timezone))).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}

/** The instant of a local date and time (`YYYY-MM-DD`, `HH:MM`) in a zone; a missing or unknown zone means UTC. */
export function fromLocalParts(date: string, time: string, timezone: string | null): Date {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) throw new Error(`"${date} ${time}" is not a date and time`);
  return localTimeToInstant(+d[1], +d[2], +d[3], +t[1], +t[2], usableZone(timezone));
}

/** The instant a calendar day (`YYYY-MM-DD`) begins in a zone. The day ends where the next one begins. */
export function dayStart(date: string, timezone: string | null): Date {
  return fromLocalParts(date, '00:00', timezone);
}
