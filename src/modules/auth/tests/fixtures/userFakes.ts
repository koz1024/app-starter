import { User } from '../../domain/models/User';
import type { Sessions } from '../../../../shared/auth/Sessions';
import type { UserStore } from '../../infrastructure/stores/UserStore';

export type UserParams = ConstructorParameters<typeof User>[0];

export function makeUser(over: Partial<UserParams> = {}): User {
  return new User({
    id: 1, email: 'a@example.com', passwordHash: 'hash', role: 'user', sessionVersion: 1,
    createdAt: new Date(0), updatedAt: new Date(0), ...over,
  });
}

export const fakeSessions = { issue: (id: number, ver: number) => `token:${id}:${ver}` } as unknown as Sessions;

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
  asStore(): UserStore {
    return this as unknown as UserStore;
  }
}
