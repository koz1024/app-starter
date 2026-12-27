import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from './Roles.decorator';
import type { JwtUser } from './JwtUser';
import { extractToken } from './extractToken';
import type { Sessions } from './Sessions';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: Pick<Sessions, 'authenticate'>,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const requiredRoles: string[] = this.reflector.getAllAndOverride(
      ROLES_KEY,
      [ctx.getHandler(), ctx.getClass()],
    ) ?? ['all'];

    const req = ctx.switchToHttp().getRequest();

    // Always attempt authentication so req.user is available on public routes too.
    const token = extractToken(req);
    if (token) {
      const user = await this.sessions.authenticate(token);
      if (user) req.user = user;
      else if (!requiredRoles.includes('all')) throw new UnauthorizedException('Invalid token');
    }

    if (requiredRoles.includes('all')) return true;

    if (!req.user) throw new UnauthorizedException('Authentication required');
    if (requiredRoles.includes('authenticated')) return true;

    const user = req.user as JwtUser;
    if (requiredRoles.includes('owner')) return true;

    if (!requiredRoles.includes(user.role ?? '')) {
      throw new ForbiddenException('Insufficient permissions');
    }
    return true;
  }
}
