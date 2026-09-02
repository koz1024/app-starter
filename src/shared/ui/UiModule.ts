import { Module } from '@nestjs/common';
import { PartialsController } from './PartialsController';

@Module({
  controllers: [PartialsController],
})
export class UiModule {}
