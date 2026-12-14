/**
 * A redirect target taken from input, only if it is a same-origin path:
 * 1–2048 chars, starts with `/` but not `//` or `/\`, no backslash, no control character.
 */
export function safeReturnTo(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (raw.length < 1 || raw.length > 2048) return null;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return null;
  if (/\\/.test(raw) || /[\u0000-\u001F\u007F]/.test(raw)) return null;
  return raw;
}

/** `pathname + search` of an absolute URL; no host check, only the path is used. */
export function pathOfUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const u = new URL(raw);
    return u.pathname + u.search;
  } catch {
    return null;
  }
}

/** Where an unauthenticated request is sent: the login page with the expiry notice. */
export function loginRedirectPath(returnTo: string | null): string {
  return '/login?reason=expired' + (returnTo ? '&returnTo=' + encodeURIComponent(returnTo) : '');
}
