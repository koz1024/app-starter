import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PersistenceModule } from './shared/persistence/PersistenceModule';
import { SharedAuthModule } from './shared/auth/SharedAuthModule';
import { EventsModule } from './shared/events/EventsModule';
import { UiModule } from './shared/ui/UiModule';
import { AuthModule } from './modules/auth/AuthModule';
import { CmsModule } from './modules/cms/CmsModule';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PersistenceModule,
    EventsModule,
    SharedAuthModule,
    UiModule,
    AuthModule,
    CmsModule,
  ],
})
export class AppModule {}
