import { ForbiddenException } from '@nestjs/common';
import type { JwtUser } from './JwtUser';

/**
 * Enforces the `owner` permission role: `RolesGuard` lets any authenticated
 * user through for routes tagged `owner` (it has no loaded entity to check
 * against), so the actual ownership check has to happen here, once the
 * resource has been loaded in the service layer.
 */
export function assertOwnerOrAdmin(
  user: JwtUser,
  resourceOwnerId: number,
  message = 'You do not have permission to modify this resource',
): void {
  if (user.role === 'admin' || user.sub === resourceOwnerId) return;
  throw new ForbiddenException(message);
}
