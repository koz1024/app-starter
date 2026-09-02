import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createDb } from './db';
import type { AppDb } from './db';

export type { AppDb } from './db';
export const APP_DB = Symbol('APP_DB');

@Global()
@Module({
  providers: [
    {
      provide: APP_DB,
      inject: [ConfigService],
      useFactory: (config: ConfigService): AppDb =>
        createDb(config.getOrThrow<string>('DATABASE_URL')),
    },
  ],
  exports: [APP_DB],
})
export class PersistenceModule {}
