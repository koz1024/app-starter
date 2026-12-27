import { Injectable } from '@nestjs/common';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

/** One tab of the settings page. A module registers its own from `onModuleInit`. */
export interface SettingsGroup {
  /** Names the tab in the address: `/settings#<key>`. */
  key: string;
  title: string;
  order: number;
  /** `'<module>/views/<view>'`. */
  view: string;
  data(user: JwtUser): Promise<Record<string, unknown>>;
}

@Injectable()
export class SettingsGroups {
  private readonly groups = new Map<string, SettingsGroup>();

  /** The same key replaces the earlier group. */
  register(group: SettingsGroup): void {
    this.groups.set(group.key, group);
  }

  /** By `order`, then by key. */
  all(): readonly SettingsGroup[] {
    return [...this.groups.values()].sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
  }
}
