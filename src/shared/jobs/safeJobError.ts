import { PermanentJobError } from './jobTypes';

const CODE_PATTERN = /^[\w.-]{1,64}$/;

/** The `code` of a driver or system error, also when it is wrapped as a `cause`. */
function codeOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const { code, cause } = error as { code?: unknown; cause?: unknown };
  if (typeof code === 'number') return String(code);
  if (typeof code === 'string' && CODE_PATTERN.test(code)) return code;
  return cause === error ? null : codeOf(cause);
}

/** What kind of error this is: its code, else its class name. Never its message, which can hold row values. */
export function errorKind(error: unknown): string {
  return codeOf(error) ?? (error instanceof Error ? error.constructor.name : 'unknown error');
}

/**
 * An error that is safe to store in `jobs.last_error` and to log: `what` (which holds ids only) and the kind of
 * the original error. A `PermanentJobError`, whose message the handler wrote itself, passes through.
 */
export function safeJobError(what: string, error: unknown): Error {
  if (error instanceof PermanentJobError) return error;
  return new Error(`${what}: ${errorKind(error)}`);
}
