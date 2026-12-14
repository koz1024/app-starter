import { ForbiddenException } from '@nestjs/common';
import type { JwtUser } from './JwtUser';

/**
 * Enforces a strict owner-only permission check. Unlike
 * `assertOwnerOrAdmin`, there is no admin bypass. Used by modules whose
 * ACL is "read/update/delete: owner only" (no admin role in play).
 */
export function assertOwner(
  user: JwtUser,
  resourceOwnerId: number,
  message = 'You do not have permission to access this resource',
): void {
  if (user.sub === resourceOwnerId) return;
  throw new ForbiddenException(message);
}
