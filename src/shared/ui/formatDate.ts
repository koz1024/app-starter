import { usableZone } from '../time/usableZone';

// Keep in sync with the client-side copy in web/js/format-date.js.

/** A date and time in the given IANA zone; a missing or unsupported zone means UTC. */
export function formatDate(value: unknown, timezone?: string | null): string {
  if (value == null || value === '') return '';
  const date = new Date(value as string | number | Date);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: usableZone(timezone) });
}

/** The Handlebars `date` helper: reads the signed-in user's zone from the root view data. */
export function dateHelper(
  value: unknown,
  options?: { data?: { root?: { user?: { timezone?: string | null } | null } } },
): string {
  return formatDate(value, options?.data?.root?.user?.timezone);
}
