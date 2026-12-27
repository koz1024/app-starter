import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { Sessions } from './Sessions';
import { RolesGuard } from './RolesGuard';

@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: { expiresIn: config.get<string>('JWT_EXPIRES_IN', '7d') as any },
      }),
    }),
  ],
  providers: [
    Sessions,
    {
      provide: APP_GUARD,
      inject: [Reflector, Sessions],
      useFactory: (reflector: Reflector, sessions: Sessions) =>
        new RolesGuard(reflector, sessions),
    },
  ],
  exports: [JwtModule, Sessions],
})
export class SharedAuthModule {}
