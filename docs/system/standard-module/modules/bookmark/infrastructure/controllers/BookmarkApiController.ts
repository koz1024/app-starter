import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import type { JwtUser } from '../../../../shared/auth/JwtUser';
import { ownerScope } from '../../../../shared/auth/ownerScope';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { BookmarkService } from '../../application/services/BookmarkService';
import { CreateBookmarkSchema, UpdateBookmarkSchema } from './Bookmark.generated';

@Controller('api/bookmarks')
export class BookmarkApiController {
  constructor(private readonly bookmarkService: BookmarkService) {}

  @Get()
  @Roles('authenticated')
  async list(@CurrentUser() user: JwtUser, @Query('page') page?: string) {
    const result = await this.bookmarkService.listPaginated(Number(page), ownerScope(user));
    return { ...result, items: result.items.map((b) => b.toJSON()) };
  }

  @Get(':id')
  @Roles('owner')
  async getById(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    return (await this.bookmarkService.findById(id, ownerScope(user))).toJSON();
  }

  @Post()
  @Roles('authenticated')
  async create(@Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = CreateBookmarkSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    return (await this.bookmarkService.create({ ...parsed.data, ownerId: user.sub })).toJSON();
  }

  @Put(':id')
  @Roles('owner')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = UpdateBookmarkSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    return (await this.bookmarkService.update(id, parsed.data, ownerScope(user))).toJSON();
  }

  @Delete(':id')
  @Roles('owner')
  @HttpCode(204)
  async delete(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    await this.bookmarkService.delete(id, ownerScope(user));
  }
}
