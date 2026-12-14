import { Module } from '@nestjs/common';
import { AuthService } from './application/services/AuthService';
import { UserStore } from './infrastructure/stores/UserStore';
import { UserQuery } from './application/queries/UserQuery';
import { AuthApiController } from './infrastructure/controllers/AuthApiController';
import { AuthWebController } from './infrastructure/controllers/AuthWebController';

@Module({
  controllers: [AuthApiController, AuthWebController],
  providers: [AuthService, UserStore, UserQuery],
  exports: [UserStore, UserQuery],
})
export class AuthModule {}
