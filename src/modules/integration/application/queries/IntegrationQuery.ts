import { Injectable } from '@nestjs/common';
import { IntegrationStore } from '../../infrastructure/stores/IntegrationStore';
import type { Integration } from '../../domain/models/Integration';
import { PlatformIntegrations } from '../services/PlatformIntegrations';
import type { IntegrationKind } from '../../domain/valueObjects/IntegrationKind';

/** Read model other modules get instead of the `Integration` entity — never `secret`. */
export interface IntegrationOption {
  id: number;
  name: string;
  type: string;
}

function toOption(integration: Integration): IntegrationOption {
  return {
    id: integration.id,
    name: integration.name,
    type: integration.type.toString(),
  };
}

/**
 * Read-only integration lookups for other modules (via `public.ts`) — e.g. a module that
 * lets its owner pick a provider populates its `<select>` from `listOptions`, and validates
 * the chosen `integrationId` through `findVisible` before saving.
 */
@Injectable()
export class IntegrationQuery {
  constructor(
    private readonly integrationStore: IntegrationStore,
    private readonly platformIntegrations: PlatformIntegrations,
  ) {}

  async listOptions(kind: IntegrationKind, ownerId: number): Promise<IntegrationOption[]> {
    const all = await this.integrationStore.findAll(ownerId);
    return all.filter((integration) => integration.type.kind() === kind).map(toOption);
  }

  /** `id` must exist, belong to `ownerId`, and be of kind `kind` — otherwise `null`. */
  async findVisible(id: number, kind: IntegrationKind, ownerId: number): Promise<IntegrationOption | null> {
    const integration = await this.integrationStore.findById(id, ownerId);
    if (!integration || integration.type.kind() !== kind) return null;
    return toOption(integration);
  }

  /** Whether a call for `kind` on behalf of `ownerId` would find an integration (their own, or the platform's). */
  async isConfigured(kind: IntegrationKind, ownerId: number): Promise<boolean> {
    const owned = await this.listOptions(kind, ownerId);
    if (owned.length > 0) return true;
    return (await this.platformIntegrations.find(ownerId, kind)) !== null;
  }
}
