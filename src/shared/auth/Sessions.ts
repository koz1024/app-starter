import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { JwtUser } from './JwtUser';

interface SessionClaims {
  sub: number;
  ver: number;
}

export interface SessionUser {
  user: JwtUser;
  sessionVersion: number;
}

export type SessionLoader = (userId: number) => Promise<SessionUser | null>;

/**
 * Signs and checks session tokens. A token carries the user id and a session version, nothing else:
 * a request is accepted only while the user still exists with that version, so bumping the version
 * signs every earlier token out, and a changed role counts from the next request. The user lookup
 * is a port: the `auth` module registers it.
 */
@Injectable()
export class Sessions {
  private loader: SessionLoader | null = null;

  constructor(private readonly jwt: JwtService) {}

  useLoader(loader: SessionLoader): void {
    this.loader = loader;
  }

  issue(userId: number, sessionVersion: number): string {
    const claims: SessionClaims = { sub: userId, ver: sessionVersion };
    return this.jwt.sign(claims);
  }

  /** The signed-in user, or `null` for a bad, expired or revoked token; a loader (database) error is thrown. */
  async authenticate(token: string): Promise<JwtUser | null> {
    let claims: Partial<SessionClaims>;
    try {
      claims = await this.jwt.verifyAsync<Partial<SessionClaims>>(token);
    } catch {
      return null;
    }
    if (typeof claims.sub !== 'number' || typeof claims.ver !== 'number') return null;
    if (!this.loader) return null;
    const found = await this.loader(claims.sub);
    return found && found.sessionVersion === claims.ver ? found.user : null;
  }
}
