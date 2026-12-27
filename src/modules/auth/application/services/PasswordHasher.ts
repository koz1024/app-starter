import { Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';

/** Shortest password accepted when one is set or changed. */
export const MIN_PASSWORD_LENGTH = 8;

const BCRYPT_COST = 12;

@Injectable()
export class PasswordHasher {
  hash(password: string): Promise<string> {
    return bcrypt.hash(password, BCRYPT_COST);
  }

  /** A malformed stored hash is `false`, not an error. */
  async verify(password: string, stored: string): Promise<boolean> {
    try {
      return await bcrypt.compare(password, stored);
    } catch {
      return false;
    }
  }
}
