/** `true` for the MySQL "duplicate entry" error: a unique index the insert collided with. */
export function isDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, cause } = error as { code?: unknown; cause?: unknown };
  return code === 'ER_DUP_ENTRY' || (cause !== undefined && cause !== error && isDuplicateKeyError(cause));
}
