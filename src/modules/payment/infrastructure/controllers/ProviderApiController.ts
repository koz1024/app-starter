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
import { ProviderService } from '../../application/services/ProviderService';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { ownerScope } from '../../../../shared/auth/ownerScope';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

const CreateProviderSchema = z.object({
  name:   z.string().min(1).max(255),
  type:   z.string().max(255).optional(),
  config: z.string(),
});

const UpdateProviderSchema = z.object({
  name:   z.string().min(1).max(255).optional(),
  type:   z.string().max(255).optional(),
  config: z.string().optional(),
});

// The keys are never DTO fields (the service seals them, they are never stored raw), so they are
// added outside the two generated schemas above, where a `generate` re-run can't drop them.
// Write-only: no response ever carries them back.
const ProviderKeyFields = {
  secretKey:     z.string().max(255).optional(),
  webhookSecret: z.string().max(255).optional(),
};
const CreateProviderRequestSchema = CreateProviderSchema.extend(ProviderKeyFields);
const UpdateProviderRequestSchema = UpdateProviderSchema.extend(ProviderKeyFields);

@Controller('api/providers')
export class ProviderApiController {
  constructor(private readonly providerService: ProviderService) {}

  @Get()
  @Roles('authenticated')
  async list(@CurrentUser() user: JwtUser, @Query('page') page?: string) {
    const result = await this.providerService.listPaginated(parseInt(page ?? '1', 10) || 1, ownerScope(user));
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
    const provider = await this.providerService.findById(id, ownerScope(user));
    return provider.toJSON();
  }

  @Post()
  @Roles('authenticated')
  async create(@Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = CreateProviderRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const provider = await this.providerService.create({ ...parsed.data, ownerId: user.sub });
    return provider.toJSON();
  }

  @Put(':id')
  @Roles('owner')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = UpdateProviderRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const provider = await this.providerService.update(id, parsed.data, ownerScope(user));
    return provider.toJSON();
  }

  @Delete(':id')
  @Roles('owner')
  @HttpCode(204)
  async delete(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    await this.providerService.delete(id, ownerScope(user));
  }
}
