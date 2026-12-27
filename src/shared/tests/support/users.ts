import type { JwtUser } from '../../auth/JwtUser';

/** A signed-in user for unit tests of controllers and services. */
export function jwtUser(sub: number, over: Partial<JwtUser> = {}): JwtUser {
  return { sub, email: `user${sub}@example.com`, role: 'user', name: null, timezone: null, ...over };
}
