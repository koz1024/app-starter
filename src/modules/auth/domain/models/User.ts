import { Email } from '../valueObjects/Email';
import { Timezone } from '../valueObjects/Timezone';

export type UserRole = 'admin' | 'editor' | 'user';

export class User {
  readonly id: number;
  readonly email: Email;
  readonly passwordHash: string;
  readonly role: UserRole;
  readonly name: string | null;
  readonly timezone: Timezone | null;
  /** Session tokens carry it; bumping it ends every session. */
  readonly sessionVersion: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    email: string;
    passwordHash: string;
    role: UserRole;
    name: string | null;
    timezone: string | null;
    sessionVersion: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    this.id = params.id;
    this.email = Email.create(params.email);
    this.passwordHash = params.passwordHash;
    this.role = params.role;
    this.name = params.name;
    this.timezone = params.timezone === null ? null : Timezone.fromExisting(params.timezone);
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
      name: this.name,
      timezone: this.timezone === null ? null : this.timezone.toString(),
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
