import {
  Controller,
  Get,
  Post,
  Put,
  Param,
  Query,
  Body,
  ParseIntPipe,
  BadRequestException,
} from '@nestjs/common';
import { z } from 'zod/v4';
import { PriceService } from '../../application/services/PriceService';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { ownerScope } from '../../../../shared/auth/ownerScope';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

const CreatePriceSchema = z.object({
  productId:            z.number(),
  providerId:           z.number(),
  oldPrice:             z.string().max(255).nullable().optional(),
  pricingType:          z.string().max(255).optional(),
  currentPrice:         z.string().max(255),
  expiresAt:            z.coerce.date().nullable().optional(),
  countdownSeconds:     z.number().nullable().optional(),
  regularPrice:         z.string().max(255),
  currencyCode:         z.string().max(3).regex(/[A-Z]{3}/),
  currencySymbol:       z.string().max(16),
  billingInterval:      z.string().max(8).regex(/^day$|^week$|^month$|^year$/).nullable().optional(),
  billingIntervalCount: z.number().min(1).nullable().optional(),
  trialDays:            z.number().min(1).max(730).nullable().optional(),
});

const UpdatePriceSchema = z.object({
  productId:            z.number().optional(),
  providerId:           z.number().optional(),
  oldPrice:             z.string().max(255).nullable().optional(),
  pricingType:          z.string().max(255).optional(),
  currentPrice:         z.string().max(255).optional(),
  expiresAt:            z.coerce.date().nullable().optional(),
  countdownSeconds:     z.number().nullable().optional(),
  regularPrice:         z.string().max(255).optional(),
  currencyCode:         z.string().max(3).regex(/[A-Z]{3}/).optional(),
  currencySymbol:       z.string().max(16).optional(),
  billingInterval:      z.string().max(8).regex(/^day$|^week$|^month$|^year$/).nullable().optional(),
  billingIntervalCount: z.number().min(1).nullable().optional(),
  trialDays:            z.number().min(1).max(730).nullable().optional(),
});

@Controller('api/prices')
export class PriceApiController {
  constructor(private readonly priceService: PriceService) {}

  @Get()
  @Roles('authenticated')
  async list(@CurrentUser() user: JwtUser, @Query('page') page?: string) {
    const result = await this.priceService.listPaginated(parseInt(page ?? '1', 10) || 1, ownerScope(user));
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
    const price = await this.priceService.findById(id, ownerScope(user));
    return price.toJSON();
  }

  @Post()
  @Roles('authenticated')
  async create(@Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = CreatePriceSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const price = await this.priceService.create({ ...parsed.data, ownerId: user.sub });
    return price.toJSON();
  }

  @Put(':id')
  @Roles('owner')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = UpdatePriceSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const price = await this.priceService.update(id, parsed.data, ownerScope(user));
    return price.toJSON();
  }
}
