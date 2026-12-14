import { Injectable } from '@nestjs/common';
import { UserStore } from '../../infrastructure/stores/UserStore';

/** What other modules may know about a user: never the password hash. */
export interface UserSummary {
  id: number;
  email: string;
  role: string;
}

/** Read-only user lookups for other modules (via `public.ts`), e.g. emails for a list of payers. */
@Injectable()
export class UserQuery {
  constructor(private readonly userStore: UserStore) {}

  /** Users matching every filter given: `ids` (an empty list matches nobody) and an `email` substring. */
  async summaries(filter: { ids?: number[]; email?: string }): Promise<UserSummary[]> {
    return (await this.userStore.findSummaries(filter)).map((u) => ({ id: u.id, email: u.email.toString(), role: u.role }));
  }
}
