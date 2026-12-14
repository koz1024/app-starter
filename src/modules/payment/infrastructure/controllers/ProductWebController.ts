import {
  BadRequestException,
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
import { ProductService } from '../../application/services/ProductService';
import { PriceService } from '../../application/services/PriceService';
import { Product } from '../../domain/models/Product';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { ownerScope } from '../../../../shared/auth/ownerScope';
import { RenderX } from '../../../../shared/ui/render-x.interceptor';
import type { JwtUser } from '../../../../shared/auth/JwtUser';
import { domainErrorToFields, emptyToNullFields } from './formParse';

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

function canEditProduct(user: JwtUser | undefined, product: Product): boolean {
  return !!user && (user.role === 'admin' || user.sub === product.ownerId);
}

@Controller('products')
export class ProductWebController {
  constructor(
    private readonly productService: ProductService,
    private readonly priceService: PriceService,
  ) {}

  // NOTE: every @RenderX handler below also declares an (unused) @Res()
  // parameter. @RenderX writes the response itself (res.send/res.json), so
  // Nest must be told the route is manually handled — otherwise it tries to
  // serialize the raw Express Response a second time, which crashes with
  // "Converting circular structure to JSON" (Response -> socket -> parser
  // -> socket).

  @Get()
  @Roles('authenticated')
  @RenderX('payment/views/productList', 'Products')
  async list(@Res() _res: Response, @CurrentUser() user: JwtUser, @Query('page') page?: string) {
    const result = await this.productService.listPaginated(parseInt(page ?? '1', 10) || 1, ownerScope(user));
    return {
      products: await this.listRows(result.items, user),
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
  @RenderX('payment/views/productNew', 'New Product')
  newForm(@Res() _res: Response) {
    return {};
  }

  @Get('search')
  @Roles('authenticated')
  @RenderX('payment/views/productList', 'Search Products')
  async search(@Res() _res: Response, @CurrentUser() user: JwtUser, @Query('q') q?: string) {
    const query = (q ?? '').trim();
    const results = await this.productService.search(query, ownerScope(user));
    return {
      products: await this.listRows(results, user),
      pagination: null,
      query,
    };
  }

  @Get(':id')
  @Roles('owner')
  @RenderX('payment/views/productDetail', '${product.name}')
  async detail(@Res() _res: Response, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    const product = await this.productService.findById(id, ownerScope(user));
    const prices = await this.priceService.listByProduct(product.id);
    return {
      product: product.toJSON(),
      prices: prices.map((p) => ({ id: p.id, label: p.displayLabel() })),
      canEdit: canEditProduct(user, product),
    };
  }

  @Get(':id/edit')
  @Roles('owner')
  @RenderX('payment/views/productEdit', 'Edit – ${product.name}')
  async editForm(@Res() _res: Response, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    const product = await this.productService.findById(id, ownerScope(user));
    return { product: product.toJSON() };
  }

  @Post()
  @Roles('authenticated')
  async create(@Body() body: unknown, @CurrentUser() user: JwtUser, @Res() res: Response) {
    const parsed = CreateProductSchema.safeParse(emptyToNullFields(body, ['description']));
    if (!parsed.success) {
      return res.status(422).json({ errors: parsed.error.flatten().fieldErrors });
    }
    try {
      const product = await this.productService.create({ ...parsed.data, ownerId: user.sub });
      res.setHeader('HX-Location', JSON.stringify({ path: `/products/${product.id}`, target: '#main', swap: 'innerHTML' }));
      return res.status(200).send('');
    } catch (e) {
      if (e instanceof BadRequestException) {
        return res.status(422).json({ errors: domainErrorToFields(e) });
      }
      throw e;
    }
  }

  @Put(':id')
  @Roles('owner')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() user: JwtUser, @Res() res: Response) {
    const parsed = UpdateProductSchema.safeParse(emptyToNullFields(body, ['description']));
    if (!parsed.success) {
      return res.status(422).json({ errors: parsed.error.flatten().fieldErrors });
    }
    try {
      const updated = await this.productService.update(id, parsed.data, ownerScope(user));
      res.setHeader('HX-Location', JSON.stringify({ path: `/products/${updated.id}`, target: '#main', swap: 'innerHTML' }));
      return res.status(200).send('');
    } catch (e) {
      if (e instanceof BadRequestException) {
        return res.status(422).json({ errors: domainErrorToFields(e) });
      }
      throw e;
    }
  }

  private async listRows(products: Product[], user: JwtUser) {
    return Promise.all(products.map(async (m) => ({
      ...m.toJSON(),
      canEdit: canEditProduct(user, m),
    })));
  }

  @Delete(':id')
  @Roles('owner')
  async delete(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser, @Res() res: Response) {
    await this.productService.delete(id, ownerScope(user));
    // 200 + empty body (not 204: htmx doesn't swap on 204), then the list.
    res.setHeader('HX-Location', JSON.stringify({ path: '/products', target: '#main', swap: 'innerHTML' }));
    return res.status(200).send('');
  }
}
