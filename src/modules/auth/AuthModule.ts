import { Module } from '@nestjs/common';
import { AuthService } from './application/services/AuthService';
import { UserStore } from './infrastructure/stores/UserStore';
import { AuthApiController } from './infrastructure/controllers/AuthApiController';
import { AuthWebController } from './infrastructure/controllers/AuthWebController';

@Module({
  controllers: [AuthApiController, AuthWebController],
  providers: [AuthService, UserStore],
  exports: [UserStore],
})
export class AuthModule {}
