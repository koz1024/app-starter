import { Module } from '@nestjs/common';
import { __Model__Service } from './application/services/__Model__Service';
import { __Model__Store } from './infrastructure/stores/__Model__Store';
import { __Model__ApiController } from './infrastructure/controllers/__Model__ApiController';
import { __Model__WebController } from './infrastructure/controllers/__Model__WebController';

@Module({
  controllers: [__Model__ApiController, __Model__WebController],
  providers: [__Model__Service, __Model__Store],
})
export class __ModuleClass__ {}
