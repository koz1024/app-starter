import {
  Injectable,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { UserStore } from '../../infrastructure/stores/UserStore';
import { Email } from '../../domain/valueObjects/Email';
import { asBadRequest } from '../../../../shared/errors/domainErrors';
import { isDuplicateKeyError } from '../../../../shared/persistence/isDuplicateKeyError';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

export interface RegisterDto {
  email: string;
  password: string;
}

export interface LoginDto {
  email: string;
  password: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly userStore: UserStore,
    private readonly jwtService: JwtService,
  ) {}

  async register(dto: RegisterDto): Promise<{ token: string }> {
    const email = asBadRequest(() => Email.create(dto.email));
    const existing = await this.userStore.findByEmail(email.toString());
    if (existing) throw new ConflictException('Email already registered');

    const passwordHash = await bcrypt.hash(dto.password, 12);
    try {
      const user = await this.userStore.create({ email: email.toString(), passwordHash, role: 'user' });
      return { token: this.sign(user.id, user.email.toString(), user.role) };
    } catch (e) {
      // Two registrations at once: both passed the check above, and the unique index refused one.
      if (isDuplicateKeyError(e)) throw new ConflictException('Email already registered');
      throw e;
    }
  }

  async login(dto: LoginDto): Promise<{ token: string }> {
    const user = await this.userStore.findByEmail(dto.email.trim());
    if (!user) throw new UnauthorizedException('Invalid credentials');

    const valid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!valid) throw new UnauthorizedException('Invalid credentials');

    return { token: this.sign(user.id, user.email.toString(), user.role) };
  }

  private sign(sub: number, email: string, role: string): string {
    const payload: JwtUser = { sub, email, role };
    return this.jwtService.sign(payload);
  }
}
