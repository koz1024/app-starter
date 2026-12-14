import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Put,
  Param,
  Query,
  Body,
  ParseIntPipe,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod/v4';
import { PriceService } from '../../application/services/PriceService';
import { ProviderService } from '../../application/services/ProviderService';
import { ProductService } from '../../application/services/ProductService';
import { Price } from '../../domain/models/Price';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { ownerScope } from '../../../../shared/auth/ownerScope';
import { RenderX } from '../../../../shared/ui/render-x.interceptor';
import type { JwtUser } from '../../../../shared/auth/JwtUser';
import { domainErrorToFields, emptyToNullFields } from './formParse';

const CreatePriceSchema = z.object({
  productId:            z.coerce.number(),
  providerId:           z.coerce.number(),
  oldPrice:             z.string().max(255).nullable().optional(),
  pricingType:          z.string().max(255).optional(),
  currentPrice:         z.string().max(255),
  expiresAt:            z.coerce.date().nullable().optional(),
  countdownSeconds:     z.coerce.number().nullable().optional(),
  regularPrice:         z.string().max(255),
  currencyCode:         z.string().max(3).regex(/[A-Z]{3}/),
  currencySymbol:       z.string().max(16),
  billingInterval:      z.string().max(8).regex(/^day$|^week$|^month$|^year$/).nullable().optional(),
  billingIntervalCount: z.coerce.number().min(1).nullable().optional(),
  trialDays:            z.coerce.number().min(1).max(730).nullable().optional(),
});

const UpdatePriceSchema = z.object({
  productId:            z.coerce.number().optional(),
  providerId:           z.coerce.number().optional(),
  oldPrice:             z.string().max(255).nullable().optional(),
  pricingType:          z.string().max(255).optional(),
  currentPrice:         z.string().max(255).optional(),
  expiresAt:            z.coerce.date().nullable().optional(),
  countdownSeconds:     z.coerce.number().nullable().optional(),
  regularPrice:         z.string().max(255).optional(),
  currencyCode:         z.string().max(3).regex(/[A-Z]{3}/).optional(),
  currencySymbol:       z.string().max(16).optional(),
  billingInterval:      z.string().max(8).regex(/^day$|^week$|^month$|^year$/).nullable().optional(),
  billingIntervalCount: z.coerce.number().min(1).nullable().optional(),
  trialDays:            z.coerce.number().min(1).max(730).nullable().optional(),
});

function canEditPrice(user: JwtUser | undefined, price: Price): boolean {
  return !!user && (user.role === 'admin' || user.sub === price.ownerId);
}

function toDatetimeLocal(d: Date | null): string {
  if (!d) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function normalizePriceBody(body: unknown): unknown {
  const next = emptyToNullFields(body, ['oldPrice', 'expiresAt', 'countdownSeconds', 'billingInterval', 'billingIntervalCount', 'trialDays']) as Record<string, unknown> | unknown;
  if (!next || typeof next !== 'object' || Array.isArray(next)) return next;
  const rec = next as Record<string, unknown>;
  if (typeof rec.currencyCode === 'string') rec.currencyCode = rec.currencyCode.trim().toUpperCase();
  return rec;
}

function priceCard(user: JwtUser, price: Price, productNames: Map<number, string>) {
  return {
    ...price.toJSON(),
    label: price.displayLabel(),
    productName: productNames.get(price.productId) ?? null,
    canEdit: canEditPrice(user, price),
  };
}

@Controller('prices')
export class PriceWebController {
  constructor(
    private readonly priceService: PriceService,
    private readonly providerService: ProviderService,
    private readonly productService: ProductService,
  ) {}

  // NOTE: every @RenderX handler below also declares an (unused) @Res()
  // parameter. @RenderX writes the response itself (res.send/res.json), so
  // Nest must be told the route is manually handled — otherwise it tries to
  // serialize the raw Express Response a second time, which crashes with
  // "Converting circular structure to JSON" (Response -> socket -> parser
  // -> socket).

  @Get()
  @Roles('authenticated')
  @RenderX('payment/views/priceList', 'Prices')
  async list(@Res() _res: Response, @CurrentUser() user: JwtUser, @Query('page') page?: string) {
    const result = await this.priceService.listPaginated(parseInt(page ?? '1', 10) || 1, ownerScope(user));
    const productNames = await this.productNames(result.items);
    return {
      prices: result.items.map((m) => priceCard(user, m, productNames)),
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
  @RenderX('payment/views/priceNew', 'New Price')
  async newForm(@Res() _res: Response, @CurrentUser() user: JwtUser) {
    return { providers: await this.providerOptions(user), products: await this.productOptions(user) };
  }

  @Get('search')
  @Roles('authenticated')
  @RenderX('payment/views/priceList', 'Search Prices')
  async search(@Res() _res: Response, @CurrentUser() user: JwtUser, @Query('q') q?: string) {
    const query = (q ?? '').trim();
    const results = await this.priceService.search(query, ownerScope(user));
    const productNames = await this.productNames(results);
    return {
      prices: results.map((m) => priceCard(user, m, productNames)),
      pagination: null,
      query,
    };
  }

  @Get(':id')
  @Roles('owner')
  @RenderX('payment/views/priceDetail', '${price.currencyCode} ${price.currentPrice}')
  async detail(@Res() _res: Response, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    const price = await this.priceService.findById(id, ownerScope(user));
    const productNames = await this.productNames([price]);
    return {
      price: price.toJSON(),
      billingLabel: price.billingLabel(),
      productName: productNames.get(price.productId) ?? null,
      canEdit: canEditPrice(user, price),
    };
  }

  @Get(':id/edit')
  @Roles('owner')
  @RenderX('payment/views/priceEdit', 'Edit price')
  async editForm(@Res() _res: Response, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    const price = await this.priceService.findById(id, ownerScope(user));
    return {
      price: price.toJSON(),
      expiresAtLocal: toDatetimeLocal(price.expiresAt),
      providers: await this.providerOptions(user),
      products: await this.productOptions(user),
    };
  }

  @Post()
  @Roles('authenticated')
  async create(@Body() body: unknown, @CurrentUser() user: JwtUser, @Res() res: Response) {
    const parsed = CreatePriceSchema.safeParse(normalizePriceBody(body));
    if (!parsed.success) {
      return res.status(422).json({ errors: parsed.error.flatten().fieldErrors });
    }
    try {
      const price = await this.priceService.create({ ...parsed.data, ownerId: user.sub });
      res.setHeader('HX-Location', JSON.stringify({ path: `/prices/${price.id}`, target: '#main', swap: 'innerHTML' }));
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
    const parsed = UpdatePriceSchema.safeParse(normalizePriceBody(body));
    if (!parsed.success) {
      return res.status(422).json({ errors: parsed.error.flatten().fieldErrors });
    }
    try {
      const updated = await this.priceService.update(id, parsed.data, ownerScope(user));
      res.setHeader('HX-Location', JSON.stringify({ path: `/prices/${updated.id}`, target: '#main', swap: 'innerHTML' }));
      return res.status(200).send('');
    } catch (e) {
      if (e instanceof BadRequestException) {
        return res.status(422).json({ errors: domainErrorToFields(e) });
      }
      throw e;
    }
  }

  private async productNames(prices: Price[]): Promise<Map<number, string>> {
    const products = await this.productService.findByIds([...new Set(prices.map((p) => p.productId))]);
    return new Map(products.map((p) => [p.id, p.name]));
  }

  private async productOptions(user: JwtUser) {
    const products = await this.productService.listAll(ownerScope(user));
    return products.map((p) => ({ id: p.id, label: `${p.name} (${p.key})` }));
  }

  private async providerOptions(user: JwtUser) {
    const providers = await this.providerService.listAll(ownerScope(user));
    return providers.map((p) => ({ id: p.id, label: `${p.name} (${p.type.toString()})` }));
  }
}
