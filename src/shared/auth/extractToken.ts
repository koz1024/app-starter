/** The caller's JWT: the `Authorization: Bearer` header first, then the `access_token` cookie. */
export function extractToken(req: {
  headers?: Record<string, unknown>;
  cookies?: Record<string, unknown>;
}): string | null {
  const auth = req.headers?.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) return auth.slice(7);
  const cookie = req.cookies?.access_token;
  return typeof cookie === 'string' ? cookie : null;
}
