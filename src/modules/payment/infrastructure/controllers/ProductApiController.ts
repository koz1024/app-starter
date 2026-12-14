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
import { ProductService } from '../../application/services/ProductService';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { ownerScope } from '../../../../shared/auth/ownerScope';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

const CreateProductSchema = z.object({
  key:                 z.string().max(64).regex(/^[a-zA-Z][a-zA-Z0-9_]*$/),
  name:                z.string().min(1).max(255),
  description:         z.string().nullable().optional(),
});

const UpdateProductSchema = z.object({
  key:                 z.string().max(64).regex(/^[a-zA-Z][a-zA-Z0-9_]*$/).optional(),
  name:                z.string().min(1).max(255).optional(),
  description:         z.string().nullable().optional(),
});

@Controller('api/products')
export class ProductApiController {
  constructor(private readonly productService: ProductService) {}

  @Get()
  @Roles('authenticated')
  async list(@CurrentUser() user: JwtUser, @Query('page') page?: string) {
    const result = await this.productService.listPaginated(parseInt(page ?? '1', 10) || 1, ownerScope(user));
    return {
      items: result.items.map((m) => m.toJSON()),
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      totalPages: result.totalPages,
    };
  }

  @Get(':id')
  @Roles('owner')
  async getById(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    const product = await this.productService.findById(id, ownerScope(user));
    return product.toJSON();
  }

  @Post()
  @Roles('authenticated')
  async create(@Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = CreateProductSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const product = await this.productService.create({ ...parsed.data, ownerId: user.sub });
    return product.toJSON();
  }

  @Put(':id')
  @Roles('owner')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = UpdateProductSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const product = await this.productService.update(id, parsed.data, ownerScope(user));
    return product.toJSON();
  }

  @Delete(':id')
  @Roles('owner')
  @HttpCode(204)
  async delete(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    await this.productService.delete(id, ownerScope(user));
  }
}
