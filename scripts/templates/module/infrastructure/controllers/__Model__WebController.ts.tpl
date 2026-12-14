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
import { __Model__Service } from '../../application/services/__Model__Service';
import { __Model__ } from '../../domain/models/__Model__';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { ownerScope } from '../../../../shared/auth/ownerScope';
import { RenderX } from '../../../../shared/ui/render-x.interceptor';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

const Create__Model__Schema = z.object({
  name: z.string().min(1).max(255),
});

const Update__Model__Schema = z.object({
  name: z.string().min(1).max(255).optional(),
});

function canEdit__Model__(user: JwtUser | undefined, __model__: __Model__): boolean {
  return !!user && (user.role === 'admin' || user.sub === __model__.ownerId);
}

@Controller('__routePrefix__')
export class __Model__WebController {
  constructor(private readonly __model__Service: __Model__Service) {}

  // NOTE: every @RenderX handler below also declares an (unused) @Res()
  // parameter. @RenderX writes the response itself (res.send/res.json), so
  // Nest must be told the route is manually handled — otherwise it tries to
  // serialize the raw Express Response a second time, which crashes with
  // "Converting circular structure to JSON" (Response -> socket -> parser
  // -> socket).

  @Get()
  @Roles('authenticated')
  @RenderX('__moduleDir__/views/__model__List', '__TitlePlural__')
  async list(@Res() _res: Response, @CurrentUser() user: JwtUser, @Query('page') page?: string) {
    const result = await this.__model__Service.listPaginated(parseInt(page ?? '1', 10) || 1, ownerScope(user));
    return {
      __models__: result.items.map((m) => ({ ...m.toJSON(), canEdit: canEdit__Model__(user, m) })),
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
  @RenderX('__moduleDir__/views/__model__New', 'New __Title__')
  newForm(@Res() _res: Response) {
    return {};
  }

  @Get('search')
  @Roles('authenticated')
  @RenderX('__moduleDir__/views/__model__List', 'Search __TitlePlural__')
  async search(@Res() _res: Response, @CurrentUser() user: JwtUser, @Query('q') q?: string) {
    const query = (q ?? '').trim();
    const results = await this.__model__Service.search(query, ownerScope(user));
    return {
      __models__: results.map((m) => ({ ...m.toJSON(), canEdit: canEdit__Model__(user, m) })),
      pagination: null,
      query,
    };
  }

  @Get(':id')
  @Roles('owner')
  @RenderX('__moduleDir__/views/__model__Detail', '${__model__.name}')
  async detail(@Res() _res: Response, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    const __model__ = await this.__model__Service.findById(id, ownerScope(user));
    return { __model__: __model__.toJSON(), canEdit: canEdit__Model__(user, __model__) };
  }

  @Get(':id/edit')
  @Roles('owner')
  @RenderX('__moduleDir__/views/__model__Edit', 'Edit – ${__model__.name}')
  async editForm(@Res() _res: Response, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    const __model__ = await this.__model__Service.findById(id, ownerScope(user));
    return { __model__: __model__.toJSON() };
  }

  @Post()
  @Roles('authenticated')
  async create(@Body() body: unknown, @CurrentUser() user: JwtUser, @Res() res: Response) {
    const parsed = Create__Model__Schema.safeParse(body);
    if (!parsed.success) {
      return res.status(422).json({ errors: parsed.error.flatten().fieldErrors });
    }
    const __model__ = await this.__model__Service.create({ ...parsed.data, ownerId: user.sub });
    res.setHeader('HX-Location', JSON.stringify({ path: `/__routePrefix__/${__model__.id}`, target: '#main', swap: 'innerHTML' }));
    return res.status(200).send('');
  }

  @Put(':id')
  @Roles('owner')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() user: JwtUser, @Res() res: Response) {
    const parsed = Update__Model__Schema.safeParse(body);
    if (!parsed.success) {
      return res.status(422).json({ errors: parsed.error.flatten().fieldErrors });
    }
    const updated = await this.__model__Service.update(id, parsed.data, ownerScope(user));
    res.setHeader('HX-Location', JSON.stringify({ path: `/__routePrefix__/${updated.id}`, target: '#main', swap: 'innerHTML' }));
    return res.status(200).send('');
  }

  @Delete(':id')
  @Roles('owner')
  async delete(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser, @Res() res: Response) {
    await this.__model__Service.delete(id, ownerScope(user));
    // Deliberately 200 + empty body, not 204: htmx does not swap content
    // for 204 responses by default, which would leave the deleted card's
    // element in the DOM instead of removing it via hx-swap="outerHTML".
    return res.status(200).send('');
  }
}
