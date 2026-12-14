import { Injectable } from '@nestjs/common';
import { IntegrationService } from './IntegrationService';
import { SecretBox } from '../../../../shared/crypto/SecretBox';
import { decryptedConfig } from './decryptedConfig';
import { llmGatewayFor, emailGatewayFor } from '../gateways/gatewayFactories';

/**
 * Backs the integration edit page's "Test" button: a real authenticated call against the
 * live provider, using the key and settings as saved (not what's currently in the form —
 * save first, then test). For an email integration this sends an actual test message, since
 * neither Resend nor Mailgun exposes a cheaper way to confirm both the key and the sending
 * domain are good.
 */
@Injectable()
export class IntegrationTester {
  constructor(
    private readonly integrationService: IntegrationService,
    private readonly secretBox: SecretBox,
  ) {}

  async test(id: number, ownerId: number | undefined, testEmailTo: string | undefined): Promise<void> {
    const integration = await this.integrationService.findById(id, ownerId);
    const config = decryptedConfig(integration, this.secretBox);
    const type = integration.type.toString();

    if (integration.type.kind() === 'llm') {
      await llmGatewayFor(type).verify(config);
      return;
    }

    if (!testEmailTo) throw new Error('No email address to send the test to');
    await emailGatewayFor(type).verify(config, testEmailTo);
  }
}
