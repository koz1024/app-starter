import { Module, OnModuleInit } from '@nestjs/common';
import { AuthService } from './application/services/AuthService';
import { AccountService } from './application/services/AccountService';
import { PasswordHasher } from './application/services/PasswordHasher';
import { SettingsGroups } from './application/settings/SettingsGroups';
import { accountSettings } from './application/settings/accountSettings';
import { UserStore } from './infrastructure/stores/UserStore';
import { UserQuery } from './application/queries/UserQuery';
import { HomePages } from './application/home/HomePages';
import { Sessions } from '../../shared/auth/Sessions';
import { AuthApiController } from './infrastructure/controllers/AuthApiController';
import { AuthWebController } from './infrastructure/controllers/AuthWebController';
import { AccountApiController } from './infrastructure/controllers/AccountApiController';
import { AccountWebController } from './infrastructure/controllers/AccountWebController';
import { SettingsWebController } from './infrastructure/controllers/SettingsWebController';

@Module({
  controllers: [AuthApiController, AuthWebController, AccountApiController, AccountWebController, SettingsWebController],
  providers: [AuthService, AccountService, PasswordHasher, UserStore, UserQuery, HomePages, SettingsGroups],
  exports: [UserStore, UserQuery, HomePages, SettingsGroups],
})
export class AuthModule implements OnModuleInit {
  constructor(
    private readonly sessions: Sessions,
    private readonly userStore: UserStore,
    private readonly accounts: AccountService,
    private readonly groups: SettingsGroups,
  ) {}

  onModuleInit(): void {
    this.groups.register({
      key: 'account',
      title: 'Account',
      order: 10,
      view: 'auth/views/settingsAccount',
      data: (user) => accountSettings(this.accounts, user),
    });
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
