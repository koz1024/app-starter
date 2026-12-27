import { Global, Module } from '@nestjs/common';
import { APP_FILTER, HttpAdapterHost } from '@nestjs/core';
import { Sessions } from '../auth/Sessions';
import { PartialsController } from './PartialsController';
import { WebErrorRealms } from './errors/WebErrorRealms';
import { WebExceptionFilter } from './errors/WebExceptionFilter';

@Global()
@Module({
  controllers: [PartialsController],
  providers: [
    WebErrorRealms,
    {
      provide: APP_FILTER,
      inject: [WebErrorRealms, Sessions, HttpAdapterHost],
      useFactory: (realms: WebErrorRealms, sessions: Sessions, host: HttpAdapterHost) =>
        new WebExceptionFilter(realms, sessions, host.httpAdapter),
    },
  ],
  exports: [WebErrorRealms],
})
export class UiModule {}
