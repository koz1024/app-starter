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
import { IntegrationService } from '../../application/services/IntegrationService';
import { IntegrationTester } from '../../application/services/IntegrationTester';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { ownerScope } from '../../../../shared/auth/ownerScope';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

const CreateIntegrationSchema = z.object({
  name:     z.string().min(1).max(255),
  type:     z.string().max(255),
  settings: z.string(),
});

const UpdateIntegrationSchema = z.object({
  name:     z.string().min(1).max(255).optional(),
  settings: z.string().optional(),
});

// `apiKey` is never a DTO field (the service seals it, it's never stored raw) — kept out of
// the two generated schemas above via `.extend()` so a `generate` re-run can't drop it.
const CreateIntegrationRequestSchema = CreateIntegrationSchema.extend({ apiKey: z.string().min(1) });
const UpdateIntegrationRequestSchema = UpdateIntegrationSchema.extend({ apiKey: z.string().optional() });

@Controller('api/integrations')
export class IntegrationApiController {
  constructor(
    private readonly integrationService: IntegrationService,
    private readonly integrationTester: IntegrationTester,
  ) {}

  @Get()
  @Roles('authenticated')
  async list(@CurrentUser() user: JwtUser, @Query('page') page?: string) {
    const result = await this.integrationService.listPaginated(parseInt(page ?? '1', 10) || 1, ownerScope(user));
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
    const integration = await this.integrationService.findById(id, ownerScope(user));
    return integration.toJSON();
  }

  @Post()
  @Roles('authenticated')
  async create(@Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = CreateIntegrationRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const integration = await this.integrationService.create({ ...parsed.data, ownerId: user.sub });
    return integration.toJSON();
  }

  @Put(':id')
  @Roles('owner')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = UpdateIntegrationRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const integration = await this.integrationService.update(id, parsed.data, ownerScope(user));
    return integration.toJSON();
  }

  @Post(':id/test')
  @Roles('owner')
  @HttpCode(200)
  async test(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser, @Body() body: unknown) {
    const parsed = z.object({ to: z.string().email().optional() }).safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    try {
      await this.integrationTester.test(id, ownerScope(user), parsed.data.to ?? user.email);
      return { ok: true };
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }

  @Delete(':id')
  @Roles('owner')
  @HttpCode(204)
  async delete(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    await this.integrationService.delete(id, ownerScope(user));
  }
}
