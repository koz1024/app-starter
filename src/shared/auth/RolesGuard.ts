import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ROLES_KEY } from './Roles.decorator';
import type { JwtUser } from './JwtUser';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const requiredRoles: string[] = this.reflector.getAllAndOverride(
      ROLES_KEY,
      [ctx.getHandler(), ctx.getClass()],
    ) ?? ['all'];

    const req = ctx.switchToHttp().getRequest();

    // Always attempt token parsing so req.user is available on public routes too.
    const token = this.extractToken(req);
    if (token) {
      try {
        const user: JwtUser = await this.jwtService.verifyAsync(token);
        req.user = user;
      } catch {
        if (!requiredRoles.includes('all')) {
          throw new UnauthorizedException('Invalid token');
        }
      }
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

  private extractToken(req: Record<string, any>): string | null {
    const auth: string = req.headers?.authorization ?? '';
    if (auth.startsWith('Bearer ')) return auth.slice(7);
    return req.cookies?.access_token ?? null;
  }
}
