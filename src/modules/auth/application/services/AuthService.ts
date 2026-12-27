import {
  Injectable,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { UserStore } from '../../infrastructure/stores/UserStore';
import { PasswordHasher } from './PasswordHasher';
import { Timezone } from '../../domain/valueObjects/Timezone';
import { Email } from '../../domain/valueObjects/Email';
import { asBadRequest } from '../../../../shared/errors/domainErrors';
import { isDuplicateKeyError } from '../../../../shared/persistence/isDuplicateKeyError';
import { Sessions } from '../../../../shared/auth/Sessions';

export interface RegisterDto {
  email: string;
  password: string;
  /** The browser's IANA zone; anything unusable is ignored. */
  timezone?: string;
}

export interface LoginDto {
  email: string;
  password: string;
  /** The browser's IANA zone; anything unusable is ignored. */
  timezone?: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly userStore: UserStore,
    private readonly sessions: Sessions,
    private readonly hasher: PasswordHasher,
  ) {}

  async register(dto: RegisterDto): Promise<{ token: string }> {
    const email = asBadRequest(() => Email.create(dto.email));
    const existing = await this.userStore.findByEmail(email.toString());
    if (existing) throw new ConflictException('Email already registered');

    const passwordHash = await this.hasher.hash(dto.password);
    try {
      const user = await this.userStore.create({
        email: email.toString(),
        passwordHash,
        role: 'user',
        timezone: Timezone.tryCreate(dto.timezone)?.toString() ?? null,
      });
      return { token: this.sessions.issue(user.id, user.sessionVersion) };
    } catch (e) {
      // Two registrations at once: both passed the check above, and the unique index refused one.
      if (isDuplicateKeyError(e)) throw new ConflictException('Email already registered');
      throw e;
    }
  }

  async login(dto: LoginDto): Promise<{ token: string }> {
    const user = await this.userStore.findByEmail(dto.email.trim());
    if (!user) throw new UnauthorizedException('Invalid credentials');

    const valid = await this.hasher.verify(dto.password, user.passwordHash);
    if (!valid) throw new UnauthorizedException('Invalid credentials');

    // A known timezone is never overwritten; a missing one is filled from the browser.
    if (user.timezone === null) {
      const timezone = Timezone.tryCreate(dto.timezone);
      if (timezone) await this.userStore.update(user.id, { timezone: timezone.toString() });
    }

    return { token: this.sessions.issue(user.id, user.sessionVersion) };
  }
}
