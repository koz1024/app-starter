import { Email } from '../valueObjects/Email';
import { Timezone } from '../valueObjects/Timezone';

export type UserRole = 'admin' | 'editor' | 'user';

const MAX_NAME_LENGTH = 255;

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

  /** `undefined` leaves a field alone; a blank name clears it. */
  withProfile(updates: { name?: string | null; timezone?: string }): User {
    let name = this.name;
    if (updates.name !== undefined) {
      name = updates.name?.trim() || null;
      if (name !== null && name.length > MAX_NAME_LENGTH) throw new Error(`Name must be at most ${MAX_NAME_LENGTH} characters`);
    }
    const timezone = updates.timezone === undefined ? this.timezone : Timezone.create(updates.timezone);
    return this.copy({ name, timezone: timezone === null ? null : timezone.toString() });
  }

  withEmail(email: string): User {
    return this.copy({ email: Email.create(email).toString() });
  }

  private copy(over: { email?: string; name?: string | null; timezone?: string | null }): User {
    return new User({
      ...this,
      email: this.email.toString(),
      timezone: this.timezone === null ? null : this.timezone.toString(),
      ...over,
    });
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
