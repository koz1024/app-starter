import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Query,
  Body,
  ParseIntPipe,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod/v4';
import { PageService } from '../../application/services/PageService';
import { Page } from '../../domain/models/Page';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { RenderX } from '../../../../shared/ui/render-x.interceptor';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

function toBoolean(v: unknown): boolean {
  // Checkboxes only submit a value when checked; the templates also send a
  // hidden `false` fallback so unchecking one is distinguishable from the
  // field being entirely absent. Duplicate `name`s are parsed as an array by
  // express.urlencoded — the last one submitted (the checkbox, if checked)
  // wins.
  const val = Array.isArray(v) ? v[v.length - 1] : v;
  return val === 'on' || val === 'true' || val === true;
}

const CreatePageSchema = z.object({
  title:     z.string().min(1).max(255),
  content:   z.string().min(1),
  published: z.preprocess(toBoolean, z.boolean()).optional(),
});

const UpdatePageSchema = z.object({
  title:     z.string().min(1).max(255).optional(),
  content:   z.string().optional(),
  published: z.preprocess(toBoolean, z.boolean()).optional(),
});

function canEditPage(user: JwtUser | undefined, page: Page): boolean {
  return !!user && (user.role === 'admin' || user.sub === page.authorId);
}

@Controller('pages')
export class PageWebController {
  constructor(private readonly pageService: PageService) {}

  // NOTE: every @RenderX handler below also declares an (unused) @Res()
  // parameter. @RenderX writes the response itself (res.send/res.json), so
  // Nest must be told the route is manually handled — otherwise it tries to
  // serialize the raw Express Response a second time, which crashes with
  // "Converting circular structure to JSON" (Response -> socket -> parser
  // -> socket).

  @Get()
  @Roles('all')
  @RenderX('cms/views/pageList', 'Pages')
  async list(@Res() _res: Response, @Query('page') page?: string, @CurrentUser() user?: JwtUser) {
    const result = await this.pageService.listPaginated(parseInt(page ?? '1', 10) || 1);
    return {
      pages: result.items.map((p) => ({ ...p.toJSON(), canEdit: canEditPage(user, p) })),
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

  @Get('new')
  @Roles('authenticated')
  @RenderX('cms/views/pageNew', 'New Page')
  newForm(@Res() _res: Response) {
    return {};
  }

  @Get('search')
  @Roles('all')
  @RenderX('cms/views/pageList', 'Search Pages')
  async search(@Res() _res: Response, @Query('q') q?: string, @CurrentUser() user?: JwtUser) {
    const query = (q ?? '').trim();
    const results = await this.pageService.search(query);
    return {
      pages: results.map((p) => ({ ...p.toJSON(), canEdit: canEditPage(user, p) })),
      pagination: null,
      query,
    };
  }

  @Get(':slug')
  @Roles('all')
  @RenderX('cms/views/pageDetail', '${page.title}')
  async detail(@Res() _res: Response, @Param('slug') slug: string, @CurrentUser() user?: JwtUser) {
    const page = await this.pageService.findBySlug(slug);
    return { page: page.toJSON(), canEdit: canEditPage(user, page) };
  }

  @Get(':id/edit')
  @Roles('owner', 'admin')
  @RenderX('cms/views/pageEdit', 'Edit – ${page.title}')
  async editForm(@Res() _res: Response, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    const page = await this.pageService.findEditable(id, user);
    return { page: page.toJSON() };
  }

  @Post()
  @Roles('authenticated')
  async create(@Body() body: unknown, @CurrentUser() user: JwtUser, @Res() res: Response) {
    const parsed = CreatePageSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(422).json({ errors: parsed.error.flatten().fieldErrors });
    }
    const page = await this.pageService.create({ ...parsed.data, authorId: user.sub });
    res.setHeader('HX-Location', JSON.stringify({ path: `/pages/${page.slug}`, target: '#main', swap: 'innerHTML' }));
    return res.status(200).send('');
  }

  @Put(':id')
  @Roles('owner', 'admin')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() user: JwtUser, @Res() res: Response) {
    const parsed = UpdatePageSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(422).json({ errors: parsed.error.flatten().fieldErrors });
    }
    const updated = await this.pageService.update(id, parsed.data, user);
    res.setHeader('HX-Location', JSON.stringify({ path: `/pages/${updated.slug}`, target: '#main', swap: 'innerHTML' }));
    return res.status(200).send('');
  }

  @Delete(':id')
  @Roles('owner', 'admin')
  async delete(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser, @Res() res: Response) {
    await this.pageService.delete(id, user);
    // Deliberately 200 + empty body, not 204: htmx does not swap content
    // for 204 responses by default, which would leave the deleted card's
    // element in the DOM instead of removing it via hx-swap="outerHTML".
    return res.status(200).send('');
  }
}
