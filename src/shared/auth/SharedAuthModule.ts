import { Global, Module } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD, Reflector } from '@nestjs/core';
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
    {
      provide: APP_GUARD,
      inject: [Reflector, JwtService],
      useFactory: (reflector: Reflector, jwtService: JwtService) =>
        new RolesGuard(reflector, jwtService),
    },
  ],
  exports: [JwtModule],
})
export class SharedAuthModule {}
