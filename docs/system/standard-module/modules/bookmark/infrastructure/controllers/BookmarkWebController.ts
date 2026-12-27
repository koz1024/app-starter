import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import type { JwtUser } from '../../../../shared/auth/JwtUser';
import { ownerScope } from '../../../../shared/auth/ownerScope';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { blankToNullIfPresent, emptyToNull } from '../../../../shared/forms/formParse';
import { RenderX } from '../../../../shared/ui/render-x.interceptor';
import { BookmarkService } from '../../application/services/BookmarkService';
import { CreateBookmarkFormSchema, UpdateBookmarkFormSchema } from './Bookmark.generated';

@Controller('bookmarks')
export class BookmarkWebController {
  constructor(private readonly bookmarkService: BookmarkService) {}

  // Every @RenderX handler declares an unused @Res(): @RenderX sends the response itself, and
  // without the parameter Nest would try to send the handler's result a second time and crash.

  @Get()
  @Roles('authenticated')
  @RenderX('bookmark/views/bookmarkList', 'Bookmarks')
  async list(@Res() _res: Response, @CurrentUser() user: JwtUser, @Query('page') page?: string) {
    const result = await this.bookmarkService.listPaginated(Number(page), ownerScope(user));
    return {
      bookmarks: result.items.map((b) => b.toJSON()),
      pagination: {
        page: result.page,
        totalPages: result.totalPages,
        hasPrev: result.page > 1,
        hasNext: result.page < result.totalPages,
        prevPage: result.page - 1,
        nextPage: result.page + 1,
      },
      query: '',
    };
  }

  // Fixed paths come before ':id', or Nest would match them as an id.
  @Get('new')
  @Roles('authenticated')
  @RenderX('bookmark/views/bookmarkNew', 'New bookmark')
  newForm(@Res() _res: Response) {
    return {};
  }

  @Get('search')
  @Roles('authenticated')
  @RenderX('bookmark/views/bookmarkList', 'Search bookmarks')
  async search(@Res() _res: Response, @CurrentUser() user: JwtUser, @Query('q') q?: string) {
    const query = (q ?? '').trim();
    const results = await this.bookmarkService.search(query, ownerScope(user));
    return { bookmarks: results.map((b) => b.toJSON()), pagination: null, query };
  }

  @Get(':id')
  @Roles('owner')
  @RenderX('bookmark/views/bookmarkDetail', '${bookmark.title}')
  async detail(@Res() _res: Response, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    return { bookmark: (await this.bookmarkService.findById(id, ownerScope(user))).toJSON() };
  }

  @Get(':id/edit')
  @Roles('owner')
  @RenderX('bookmark/views/bookmarkEdit', 'Edit – ${bookmark.title}')
  async editForm(@Res() _res: Response, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    return { bookmark: (await this.bookmarkService.findById(id, ownerScope(user))).toJSON() };
  }

  @Post()
  @Roles('authenticated')
  async create(@Body() body: Record<string, unknown>, @CurrentUser() user: JwtUser, @Res() res: Response) {
    const parsed = CreateBookmarkFormSchema.safeParse({ ...body, description: emptyToNull(body?.description) });
    if (!parsed.success) return res.status(422).json({ errors: parsed.error.flatten().fieldErrors });
    const created = await this.bookmarkService.create({ ...parsed.data, ownerId: user.sub });
    return this.goTo(res, `/bookmarks/${created.id}`);
  }

  @Put(':id')
  @Roles('owner')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>, @CurrentUser() user: JwtUser, @Res() res: Response) {
    const parsed = UpdateBookmarkFormSchema.safeParse({ ...body, description: blankToNullIfPresent(body ?? {}, 'description') });
    if (!parsed.success) return res.status(422).json({ errors: parsed.error.flatten().fieldErrors });
    await this.bookmarkService.update(id, parsed.data, ownerScope(user));
    return this.goTo(res, `/bookmarks/${id}`);
  }

  @Delete(':id')
  @Roles('owner')
  async delete(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser, @Res() res: Response) {
    await this.bookmarkService.delete(id, ownerScope(user));
    // 200 with an empty body, not 204: htmx doesn't swap on a 204, so the card would stay on the page.
    return res.status(200).send('');
  }

  /** After a form is saved: htmx loads the page into #main and updates the address bar. */
  private goTo(res: Response, path: string) {
    res.setHeader('HX-Location', JSON.stringify({ path, target: '#main', swap: 'innerHTML' }));
    return res.status(200).send('');
  }
}
