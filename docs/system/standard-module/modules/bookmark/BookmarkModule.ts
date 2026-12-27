import { Module } from '@nestjs/common';
import { BookmarkQuery } from './application/queries/BookmarkQuery';
import { BookmarkService } from './application/services/BookmarkService';
import { BookmarkApiController } from './infrastructure/controllers/BookmarkApiController';
import { BookmarkWebController } from './infrastructure/controllers/BookmarkWebController';
import { BookmarkStore } from './infrastructure/stores/BookmarkStore';

@Module({
  controllers: [BookmarkApiController, BookmarkWebController],
  providers: [BookmarkService, BookmarkQuery, BookmarkStore],
  // Only what public.ts exports; services and stores stay inside.
  exports: [BookmarkQuery],
})
export class BookmarkModule {}
