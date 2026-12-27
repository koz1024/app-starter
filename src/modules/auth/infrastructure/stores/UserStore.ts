import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, like, sql } from 'drizzle-orm';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { AppDb } from '../../../../shared/persistence/db';
import { users } from '../schemas/users';
import type { NewUserRow } from '../schemas/users';
import { User } from '../../domain/models/User';
import type { UserRole } from '../../domain/models/User';

@Injectable()
export class UserStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  async findByEmail(email: string): Promise<User | null> {
    const rows = await this.db
      .select()
      .from(users)
      .where(eq(users.email, email.toLowerCase()))
      .limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  async findById(id: number): Promise<User | null> {
    const rows = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  /** Users by id and/or email substring; an empty id list matches nobody. */
  async findSummaries(filter: { ids?: number[]; email?: string }): Promise<User[]> {
    if (filter.ids !== undefined && filter.ids.length === 0) return [];
    const conditions = [];
    if (filter.ids !== undefined) conditions.push(inArray(users.id, filter.ids));
    if (filter.email) conditions.push(like(users.email, `%${filter.email.replace(/[\\%_]/g, (c) => `\\${c}`)}%`));
    const rows = await this.db.select().from(users).where(conditions.length > 0 ? and(...conditions) : undefined);
    return rows.map((r) => this.toModel(r));
  }

  async create(data: typeof users.$inferInsert): Promise<User> {
    const result = await this.db.insert(users).values(data);
    const created = await this.findById(result[0].insertId);
    if (!created) throw new Error('Failed to retrieve created user');
    return created;
  }

  async update(id: number, data: Partial<Pick<NewUserRow, 'email' | 'name' | 'timezone'>>): Promise<User | null> {
    if (Object.keys(data).length > 0) await this.db.update(users).set(data).where(eq(users.id, id));
    return this.findById(id);
  }

  /** Also ends every earlier session. */
  async setPassword(id: number, passwordHash: string): Promise<User | null> {
    await this.db
      .update(users)
      .set({ passwordHash, sessionVersion: sql`${users.sessionVersion} + 1` })
      .where(eq(users.id, id));
    return this.findById(id);
  }

  /** Signs the user out everywhere: every token issued so far stops working. */
  async endSessions(id: number): Promise<User | null> {
    await this.db.update(users).set({ sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, id));
    return this.findById(id);
  }

  private toModel(row: typeof users.$inferSelect): User {
    return new User({
      id: row.id,
      email: row.email,
      passwordHash: row.passwordHash,
      role: row.role as UserRole,
      name: row.name,
      timezone: row.timezone,
      sessionVersion: row.sessionVersion,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
