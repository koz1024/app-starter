import { BadRequestException, Injectable } from '@nestjs/common';
import { IntegrationStore } from '../../infrastructure/stores/IntegrationStore';
import { IntegrationService } from './IntegrationService';
import { PlatformIntegrations } from './PlatformIntegrations';
import { SecretBox } from '../../../../shared/crypto/SecretBox';
import { decryptedConfig } from './decryptedConfig';
import { IntegrationNotConfiguredError } from './IntegrationErrors';
import type { Integration } from '../../domain/models/Integration';
import type { IntegrationKind } from '../../domain/valueObjects/IntegrationKind';
import type { ResolvedIntegration } from './ResolvedIntegration';

export type { ResolvedIntegration } from './ResolvedIntegration';

/**
 * Decides which integration a call actually uses, so `LlmClient`/`EmailSender` callers
 * never touch credentials themselves. Resolution order:
 *
 *   1. `integrationId`, if given — must belong to `ownerId` and match `kind`, or 400.
 *   2. The owner's integration of that `kind` (there is at most one — `IntegrationService.create` enforces it).
 *   3. The platform default (`PlatformIntegrations`) — `null` until that feature exists.
 *
 * Throws `IntegrationNotConfiguredError` (404) when none of the three apply.
 */
@Injectable()
export class IntegrationResolver {
  constructor(
    private readonly integrationStore: IntegrationStore,
    private readonly integrationService: IntegrationService,
    private readonly secretBox: SecretBox,
    private readonly platformIntegrations: PlatformIntegrations,
  ) {}

  async resolve(ownerId: number, kind: IntegrationKind, integrationId?: number | null): Promise<ResolvedIntegration> {
    if (integrationId != null) {
      const integration = await this.integrationStore.findById(integrationId, ownerId);
      if (!integration || integration.type.kind() !== kind) {
        throw new BadRequestException(`Integration #${integrationId} not found`);
      }
      return this.toResolved(integration);
    }

    const owned = await this.integrationService.findByKind(kind, ownerId);
    if (owned) return this.toResolved(owned);

    const platform = await this.platformIntegrations.find(ownerId, kind);
    if (platform) return platform;

    throw new IntegrationNotConfiguredError(kind);
  }

  private toResolved(integration: Integration): ResolvedIntegration {
    return {
      source: 'owner',
      integrationId: integration.id,
      type: integration.type.toString(),
      config: decryptedConfig(integration, this.secretBox),
    };
  }
}
