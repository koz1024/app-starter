import { User } from '../../domain/models/User';
import type { Sessions } from '../../../../shared/auth/Sessions';
import type { PasswordHasher } from '../../application/services/PasswordHasher';
import type { UserStore } from '../../infrastructure/stores/UserStore';

export type UserParams = ConstructorParameters<typeof User>[0];

export function makeUser(over: Partial<UserParams> = {}): User {
  return new User({
    id: 1, email: 'a@example.com', passwordHash: 'hash', role: 'user', name: null, timezone: null, sessionVersion: 1,
    createdAt: new Date(0), updatedAt: new Date(0), ...over,
  });
}

export const fakeSessions = { issue: (id: number, ver: number) => `token:${id}:${ver}` } as unknown as Sessions;

/** The hash of `x` is `h:x`. */
export const fakeHasher = {
  hash: async (password: string) => `h:${password}`,
  verify: async (password: string, stored: string) => stored === `h:${password}`,
} as unknown as PasswordHasher;

/** In-memory `UserStore` with the methods the auth services use. */
export class FakeUserStore {
  users: User[] = [];
  nextId = 100;
  createError: unknown = null;

  add(over: Partial<UserParams> = {}): User {
    const user = makeUser({ id: this.nextId++, ...over });
    this.users.push(user);
    return user;
  }
  async findByEmail(email: string) {
    return this.users.find((u) => u.email.toString() === email.toLowerCase()) ?? null;
  }
  async findById(id: number) {
    return this.users.find((u) => u.id === id) ?? null;
  }
  async create(data: Parameters<UserStore['create']>[0]) {
    if (this.createError) throw this.createError;
    return this.add(data as Partial<UserParams>);
  }
  async update(id: number, data: Partial<UserParams>) {
    return this.replace(id, data);
  }
  async setPassword(id: number, passwordHash: string) {
    return this.replace(id, { passwordHash, sessionVersion: (await this.findById(id))!.sessionVersion + 1 });
  }
  async endSessions(id: number) {
    return this.replace(id, { sessionVersion: (await this.findById(id))!.sessionVersion + 1 });
  }
  protected replace(id: number, over: Partial<UserParams>): User | null {
    const old = this.users.find((u) => u.id === id);
    if (!old) return null;
    const next = makeUser({ ...old, email: old.email.toString(), timezone: old.timezone?.toString() ?? null, ...over });
    this.users = this.users.map((u) => (u.id === id ? next : u));
    return next;
  }
  asStore(): UserStore {
    return this as unknown as UserStore;
  }
}
