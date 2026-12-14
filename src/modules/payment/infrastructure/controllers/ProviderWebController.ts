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
import { ProviderService } from '../../application/services/ProviderService';
import { Provider } from '../../domain/models/Provider';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { ownerScope } from '../../../../shared/auth/ownerScope';
import { RenderX } from '../../../../shared/ui/render-x.interceptor';
import type { JwtUser } from '../../../../shared/auth/JwtUser';
import { domainErrorToFields } from './formParse';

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

function canEditProvider(user: JwtUser | undefined, provider: Provider): boolean {
  return !!user && (user.role === 'admin' || user.sub === provider.ownerId);
}

@Controller('providers')
export class ProviderWebController {
  constructor(private readonly providerService: ProviderService) {}

  // NOTE: every @RenderX handler below also declares an (unused) @Res()
  // parameter. @RenderX writes the response itself (res.send/res.json), so
  // Nest must be told the route is manually handled — otherwise it tries to
  // serialize the raw Express Response a second time, which crashes with
  // "Converting circular structure to JSON" (Response -> socket -> parser
  // -> socket).

  @Get()
  @Roles('authenticated')
  @RenderX('payment/views/providerList', 'Providers')
  async list(@Res() _res: Response, @CurrentUser() user: JwtUser, @Query('page') page?: string) {
    const result = await this.providerService.listPaginated(parseInt(page ?? '1', 10) || 1, ownerScope(user));
    return {
      providers: result.items.map((m) => ({
        id: m.id,
        name: m.name,
        type: m.type.toString(),
        updatedAt: m.updatedAt,
        canEdit: canEditProvider(user, m),
      })),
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
  @RenderX('payment/views/providerNew', 'New Provider')
  newForm(@Res() _res: Response) {
    return {};
  }

  @Get('search')
  @Roles('authenticated')
  @RenderX('payment/views/providerList', 'Search Providers')
  async search(@Res() _res: Response, @CurrentUser() user: JwtUser, @Query('q') q?: string) {
    const query = (q ?? '').trim();
    const results = await this.providerService.search(query, ownerScope(user));
    return {
      providers: results.map((m) => ({
        id: m.id,
        name: m.name,
        type: m.type.toString(),
        updatedAt: m.updatedAt,
        canEdit: canEditProvider(user, m),
      })),
      pagination: null,
      query,
    };
  }

  @Get(':id')
  @Roles('owner')
  @RenderX('payment/views/providerDetail', '${provider.name}')
  async detail(@Res() _res: Response, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    const provider = await this.providerService.findById(id, ownerScope(user));
    return {
      provider: provider.toJSON(),
      canEdit: canEditProvider(user, provider),
    };
  }

  @Get(':id/edit')
  @Roles('owner')
  @RenderX('payment/views/providerEdit', 'Edit – ${provider.name}')
  async editForm(@Res() _res: Response, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    const provider = await this.providerService.findById(id, ownerScope(user));
    return { provider: provider.toJSON() };
  }

  @Post()
  @Roles('authenticated')
  async create(@Body() body: unknown, @CurrentUser() user: JwtUser, @Res() res: Response) {
    const parsed = CreateProviderRequestSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(422).json({ errors: parsed.error.flatten().fieldErrors });
    }
    try {
      const provider = await this.providerService.create({ ...parsed.data, ownerId: user.sub });
      res.setHeader('HX-Location', JSON.stringify({ path: `/providers/${provider.id}`, target: '#main', swap: 'innerHTML' }));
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
    const parsed = UpdateProviderRequestSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(422).json({ errors: parsed.error.flatten().fieldErrors });
    }
    try {
      const updated = await this.providerService.update(id, parsed.data, ownerScope(user));
      res.setHeader('HX-Location', JSON.stringify({ path: `/providers/${updated.id}`, target: '#main', swap: 'innerHTML' }));
      return res.status(200).send('');
    } catch (e) {
      if (e instanceof BadRequestException) {
        return res.status(422).json({ errors: domainErrorToFields(e) });
      }
      throw e;
    }
  }

  @Delete(':id')
  @Roles('owner')
  async delete(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser, @Res() res: Response) {
    await this.providerService.delete(id, ownerScope(user));
    // Deliberately 200 + empty body, not 204: htmx does not swap content
    // for 204 responses by default, which would leave the deleted card's
    // element in the DOM instead of removing it via hx-swap="outerHTML".
    return res.status(200).send('');
  }
}
