import type { JwtUser } from './JwtUser';

/**
 * Owner id to pass into owner-scoped service and store methods. `undefined` for
 * admins (unscoped: they see every row); every other logged-in user is scoped
 * to `user.sub`. Omit the argument entirely for public/unscoped access.
 */
export function ownerScope(user: JwtUser): number | undefined {
  return user.role === 'admin' ? undefined : user.sub;
}
