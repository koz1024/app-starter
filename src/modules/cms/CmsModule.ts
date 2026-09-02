import { Module } from '@nestjs/common';
import { PageService } from './application/services/PageService';
import { PageStore } from './infrastructure/stores/PageStore';
import { PageApiController } from './infrastructure/controllers/PageApiController';
import { PageWebController } from './infrastructure/controllers/PageWebController';

@Module({
  controllers: [PageApiController, PageWebController],
  providers: [PageService, PageStore],
})
export class CmsModule {}
