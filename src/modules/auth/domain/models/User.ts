import { Email } from '../valueObjects/Email';

export type UserRole = 'admin' | 'editor' | 'user';

export class User {
  readonly id: number;
  readonly email: Email;
  readonly passwordHash: string;
  readonly role: UserRole;
  /** Session tokens carry it; bumping it ends every session. */
  readonly sessionVersion: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    email: string;
    passwordHash: string;
    role: UserRole;
    sessionVersion: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    this.id = params.id;
    this.email = Email.create(params.email);
    this.passwordHash = params.passwordHash;
    this.role = params.role;
    this.sessionVersion = params.sessionVersion;
    this.createdAt = params.createdAt;
    this.updatedAt = params.updatedAt;
  }

  isAdmin(): boolean {
    return this.role === 'admin';
  }

  toJSON() {
    return {
      id: this.id,
      email: this.email.toString(),
      role: this.role,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
