import { Injectable } from '@nestjs/common';
import type { JwtUser } from '../../auth/JwtUser';
import { MEMBER_HOME } from '../../auth/memberHome';
import { loginRedirectPath } from '../../auth/returnTo';

/** A web surface with its own login, layout and notion of "member", for error pages. */
export interface WebErrorRealm {
  readonly name: string;
  matches(path: string): boolean;
  unauthenticatedPath(returnTo: string | null): string;
  readonly layout: string;
  isMember(user: JwtUser): boolean;
  homeHref(member: boolean): string | null;
  /** Extra layout data; failures are swallowed by the filter. */
  context?(hostname: string): Promise<Record<string, unknown>>;
}

export const DEFAULT_WEB_REALM: WebErrorRealm = {
  name: 'main',
  matches: () => true,
  unauthenticatedPath: loginRedirectPath,
  layout: 'layouts/main',
  isMember: () => true, // any logged-in user
  homeHref: (member) => (member ? MEMBER_HOME : '/'),
};

@Injectable()
export class WebErrorRealms {
  private readonly realms: WebErrorRealm[] = [];

  /** Appended; a realm with the same name replaces the earlier one in place. */
  register(realm: WebErrorRealm): void {
    const i = this.realms.findIndex((r) => r.name === realm.name);
    if (i >= 0) this.realms[i] = realm;
    else this.realms.push(realm);
  }

  /** The first registered realm that matches the path, else the default realm. */
  resolve(path: string): WebErrorRealm {
    return this.realms.find((r) => r.matches(path)) ?? DEFAULT_WEB_REALM;
  }
}
