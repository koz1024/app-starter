import { Injectable } from '@nestjs/common';
import type { JwtUser } from '../../../../shared/auth/JwtUser';
import type { RenderRedirect, RenderView } from '../../../../shared/ui/render-x.interceptor';

/** The page a signed-in user sees at `/`. A module registers it from `onModuleInit`. */
export interface HomePage {
  render(user: JwtUser, query: Record<string, unknown>): Promise<RenderView | RenderRedirect>;
}

@Injectable()
export class HomePages {
  private page: HomePage | null = null;

  /** Replaces the page registered before. */
  use(page: HomePage): void {
    this.page = page;
  }

  current(): HomePage | null {
    return this.page;
  }
}
