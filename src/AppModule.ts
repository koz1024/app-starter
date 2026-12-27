import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PersistenceModule } from './shared/persistence/PersistenceModule';
import { SharedAuthModule } from './shared/auth/SharedAuthModule';
import { EventsModule } from './shared/events/EventsModule';
import { CryptoModule } from './shared/crypto/CryptoModule';
import { JobsModule } from './shared/jobs/JobsModule';
import { UiModule } from './shared/ui/UiModule';
import { AuthModule } from './modules/auth/AuthModule';
import { CmsModule } from './modules/cms/CmsModule';
import { IntegrationModule } from './modules/integration/IntegrationModule';
import { PaymentModule } from './modules/payment/PaymentModule';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PersistenceModule,
    EventsModule,
    CryptoModule,
    JobsModule,
    SharedAuthModule,
    UiModule,
    AuthModule,
    CmsModule,
    IntegrationModule,
    PaymentModule,
  ],
})
export class AppModule {}
