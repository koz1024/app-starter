import { Injectable } from '@nestjs/common';
import type { IntegrationKind } from '../../domain/valueObjects/IntegrationKind';
import type { ResolvedIntegration } from './ResolvedIntegration';

/**
 * Seam for the future platform-wide "out of the box" keys (env-configured, used when an
 * owner hasn't connected an integration of their own). Returns `null` until that feature
 * is built. A real implementation needs entitlement (who may use the platform keys), usage
 * metering, and a platform-branded From address.
 */
@Injectable()
export class PlatformIntegrations {
  async find(_ownerId: number, _kind: IntegrationKind): Promise<ResolvedIntegration | null> {
    return null;
  }
}
