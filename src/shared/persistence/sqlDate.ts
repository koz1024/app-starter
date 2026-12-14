/**
 * A timestamp read from a raw `sql` expression (`max(created_at)`, a correlated subquery). The
 * mysql2 driver is set up to hand timestamps back as `YYYY-MM-DD HH:MM:SS` strings in UTC, and
 * drizzle only decodes them for real columns, so aggregates come through here. `null` stays `null`.
 */
export function toDateOrNull(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value;
  const text = String(value);
  const date = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(text) ? text : `${text.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** The later of the given dates, ignoring the empty ones; `null` when there are none. */
export function latestDate(dates: ReadonlyArray<Date | null | undefined>): Date | null {
  let latest: Date | null = null;
  for (const date of dates) {
    if (date && (latest === null || date.getTime() > latest.getTime())) latest = date;
  }
  return latest;
}
