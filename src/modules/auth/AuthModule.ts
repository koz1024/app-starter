import { Module, OnModuleInit } from '@nestjs/common';
import { AuthService } from './application/services/AuthService';
import { UserStore } from './infrastructure/stores/UserStore';
import { UserQuery } from './application/queries/UserQuery';
import { HomePages } from './application/home/HomePages';
import { Sessions } from '../../shared/auth/Sessions';
import { AuthApiController } from './infrastructure/controllers/AuthApiController';
import { AuthWebController } from './infrastructure/controllers/AuthWebController';

@Module({
  controllers: [AuthApiController, AuthWebController],
  providers: [AuthService, UserStore, UserQuery, HomePages],
  exports: [UserStore, UserQuery, HomePages],
})
export class AuthModule implements OnModuleInit {
  constructor(
    private readonly sessions: Sessions,
    private readonly userStore: UserStore,
  ) {}

  onModuleInit(): void {
    this.sessions.useLoader(async (userId) => {
      const user = await this.userStore.findById(userId);
      if (!user) return null;
      return {
        sessionVersion: user.sessionVersion,
        user: {
          sub: user.id,
          email: user.email.toString(),
          role: user.role,
          name: user.name,
          timezone: user.timezone === null ? null : user.timezone.toString(),
        },
      };
    });
  }
}
