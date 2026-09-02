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
  HttpCode,
  BadRequestException,
} from '@nestjs/common';
import { z } from 'zod/v4';
import { PageService } from '../../application/services/PageService';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

const CreatePageSchema = z.object({
  title:     z.string().min(1).max(255),
  content:   z.string().min(1),
  published: z.boolean().optional(),
});

const UpdatePageSchema = z.object({
  title:     z.string().min(1).max(255).optional(),
  content:   z.string().optional(),
  published: z.boolean().optional(),
});

@Controller('api/pages')
export class PageApiController {
  constructor(private readonly pageService: PageService) {}

  @Get()
  @Roles('all')
  async list(@Query('page') page?: string) {
    const result = await this.pageService.listPaginated(parseInt(page ?? '1', 10) || 1);
    return {
      items: result.items.map((p) => p.toJSON()),
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      totalPages: result.totalPages,
    };
  }

  @Get(':id')
  @Roles('all')
  async getById(@Param('id', ParseIntPipe) id: number) {
    const page = await this.pageService.findById(id);
    return page.toJSON();
  }

  @Post()
  @Roles('authenticated')
  async create(@Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = CreatePageSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const page = await this.pageService.create({ ...parsed.data, authorId: user.sub });
    return page.toJSON();
  }

  @Put(':id')
  @Roles('owner', 'admin')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = UpdatePageSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const page = await this.pageService.update(id, parsed.data, user);
    return page.toJSON();
  }

  @Delete(':id')
  @Roles('owner', 'admin')
  @HttpCode(204)
  async delete(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    await this.pageService.delete(id, user);
  }
}
