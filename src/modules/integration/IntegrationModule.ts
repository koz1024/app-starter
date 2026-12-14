import { Module } from '@nestjs/common';
import { IntegrationService } from './application/services/IntegrationService';
import { IntegrationStore } from './infrastructure/stores/IntegrationStore';
import { IntegrationApiController } from './infrastructure/controllers/IntegrationApiController';
import { IntegrationWebController } from './infrastructure/controllers/IntegrationWebController';
import { IntegrationQuery } from './application/queries/IntegrationQuery';
import { IntegrationResolver } from './application/services/IntegrationResolver';
import { PlatformIntegrations } from './application/services/PlatformIntegrations';
import { LlmClient } from './application/services/LlmClient';
import { EmailSender } from './application/services/EmailSender';
import { IntegrationTester } from './application/services/IntegrationTester';

@Module({
  controllers: [IntegrationApiController, IntegrationWebController],
  providers: [
    IntegrationService,
    IntegrationStore,
    IntegrationQuery,
    IntegrationResolver,
    PlatformIntegrations,
    LlmClient,
    EmailSender,
    IntegrationTester,
  ],
  exports: [IntegrationQuery, LlmClient, EmailSender],
})
export class IntegrationModule {}
