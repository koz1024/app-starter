/** `timezone` when it is an IANA zone name this Node knows, else `'UTC'`. */
export function usableZone(timezone: unknown): string {
  // Must start with a letter: Node also accepts '+05:30', which is not IANA.
  if (typeof timezone !== 'string' || !/^[A-Za-z]/.test(timezone)) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return timezone;
  } catch {
    return 'UTC';
  }
}
