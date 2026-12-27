import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { UserStore } from '../../infrastructure/stores/UserStore';
import type { User } from '../../domain/models/User';
import { Sessions } from '../../../../shared/auth/Sessions';
import { asBadRequest } from '../../../../shared/errors/domainErrors';
import { isDuplicateKeyError } from '../../../../shared/persistence/isDuplicateKeyError';
import { PasswordHasher } from './PasswordHasher';

export interface AccountView {
  id: number;
  email: string;
  name: string | null;
  timezone: string | null;
}

export const WRONG_PASSWORD = 'Current password is incorrect';

/**
 * The signed-in user's own account. A wrong current password is a 400, never a 401: HTMX
 * would take a 401 for an expired session and send the user to the login page.
 */
@Injectable()
export class AccountService {
  constructor(
    private readonly userStore: UserStore,
    private readonly sessions: Sessions,
    private readonly hasher: PasswordHasher,
  ) {}

  async get(userId: number): Promise<AccountView> {
    return this.view(await this.load(userId));
  }

  async updateProfile(userId: number, updates: { name?: string | null; timezone?: string }): Promise<AccountView> {
    const user = await this.load(userId);
    const next = asBadRequest(() => user.withProfile(updates));
    return this.view(this.found(await this.userStore.update(userId, {
      name: next.name,
      timezone: next.timezone === null ? null : next.timezone.toString(),
    })));
  }

  async changeEmail(userId: number, dto: { email: string; currentPassword?: string }): Promise<AccountView> {
    const user = await this.load(userId);
    const email = asBadRequest(() => user.withEmail(dto.email)).email.toString();
    if (email === user.email.toString()) return this.view(user);
    if (!dto.currentPassword || !(await this.hasher.verify(dto.currentPassword, user.passwordHash))) {
      throw new BadRequestException(WRONG_PASSWORD);
    }
    if (await this.userStore.findByEmail(email)) throw new ConflictException('Email already registered');
    try {
      return this.view(this.found(await this.userStore.update(userId, { email })));
    } catch (e) {
      if (isDuplicateKeyError(e)) throw new ConflictException('Email already registered');
      throw e;
    }
  }

  /** Ends every earlier session; the returned token carries the new version. */
  async changePassword(userId: number, dto: { currentPassword: string; newPassword: string }): Promise<{ token: string }> {
    const user = await this.load(userId);
    if (!(await this.hasher.verify(dto.currentPassword, user.passwordHash))) {
      throw new BadRequestException(WRONG_PASSWORD);
    }
    return this.newSession(await this.userStore.setPassword(userId, await this.hasher.hash(dto.newPassword)));
  }

  /** Ends every session; the returned token keeps the caller signed in. */
  async signOutOthers(userId: number): Promise<{ token: string }> {
    return this.newSession(await this.userStore.endSessions(userId));
  }

  private newSession(saved: User | null): { token: string } {
    const user = this.found(saved);
    return { token: this.sessions.issue(user.id, user.sessionVersion) };
  }

  private async load(userId: number): Promise<User> {
    return this.found(await this.userStore.findById(userId));
  }

  private found(user: User | null): User {
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  private view(user: User): AccountView {
    return {
      id: user.id,
      email: user.email.toString(),
      name: user.name,
      timezone: user.timezone === null ? null : user.timezone.toString(),
    };
  }
}
