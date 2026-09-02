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
import { __Model__Service } from '../../application/services/__Model__Service';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

const Create__Model__Schema = z.object({
  name: z.string().min(1).max(255),
});

const Update__Model__Schema = z.object({
  name: z.string().min(1).max(255).optional(),
});

@Controller('api/__routePrefix__')
export class __Model__ApiController {
  constructor(private readonly __model__Service: __Model__Service) {}

  @Get()
  @Roles('all')
  async list(@Query('page') page?: string) {
    const result = await this.__model__Service.listPaginated(parseInt(page ?? '1', 10) || 1);
    return {
      items: result.items.map((m) => m.toJSON()),
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      totalPages: result.totalPages,
    };
  }

  @Get(':id')
  @Roles('all')
  async getById(@Param('id', ParseIntPipe) id: number) {
    const __model__ = await this.__model__Service.findById(id);
    return __model__.toJSON();
  }

  @Post()
  @Roles('authenticated')
  async create(@Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = Create__Model__Schema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const __model__ = await this.__model__Service.create({ ...parsed.data, ownerId: user.sub });
    return __model__.toJSON();
  }

  @Put(':id')
  @Roles('owner', 'admin')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = Update__Model__Schema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const __model__ = await this.__model__Service.update(id, parsed.data, user);
    return __model__.toJSON();
  }

  @Delete(':id')
  @Roles('owner', 'admin')
  @HttpCode(204)
  async delete(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    await this.__model__Service.delete(id, user);
  }
}
