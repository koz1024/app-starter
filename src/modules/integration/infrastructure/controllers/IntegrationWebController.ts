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
import { IntegrationService } from '../../application/services/IntegrationService';
import { IntegrationTester } from '../../application/services/IntegrationTester';
import { Integration } from '../../domain/models/Integration';
import { IntegrationType } from '../../domain/valueObjects/IntegrationType';
import { INTEGRATION_KIND_LABELS, type IntegrationKind } from '../../domain/valueObjects/IntegrationKind';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { ownerScope } from '../../../../shared/auth/ownerScope';
import { RenderX } from '../../../../shared/ui/render-x.interceptor';
import type { JwtUser } from '../../../../shared/auth/JwtUser';
import { domainErrorToFields } from './formParse';

const CreateIntegrationSchema = z.object({
  name:     z.string().min(1).max(255),
  type:     z.string().max(255),
  settings: z.string(),
});

const UpdateIntegrationSchema = z.object({
  name:     z.string().min(1).max(255).optional(),
  settings: z.string().optional(),
});

function canEditIntegration(user: JwtUser | undefined, integration: Integration): boolean {
  return !!user && (user.role === 'admin' || user.sub === integration.ownerId);
}

function stringField(raw: Record<string, unknown>, key: string): string | undefined {
  return typeof raw[key] === 'string' ? (raw[key] as string) : undefined;
}

// `email`/`llm` are two literal routes (not one `:kind` route) so each has a stable URL that
// `nav.hbs`'s pathname-based breadcrumb matching (see web/js/app.js) can match exactly, and so
// they don't collide with `:id` — Nest/Express tries routes in declaration order, so both must
// stay declared above the `:id`-family routes below.
@Controller('integrations')
export class IntegrationWebController {
  constructor(
    private readonly integrationService: IntegrationService,
    private readonly integrationTester: IntegrationTester,
  ) {}

  // NOTE: every @RenderX handler below also declares an (unused) @Res()
  // parameter. @RenderX writes the response itself (res.send/res.json), so
  // Nest must be told the route is manually handled — otherwise it tries to
  // serialize the raw Express Response a second time, which crashes with
  // "Converting circular structure to JSON" (Response -> socket -> parser
  // -> socket).

  /** A per-kind "my provider" screen, always scoped to the caller (not `ownerScope`) — there is
   *  no other owner's page to land on from a bare `/integrations/email`. `:id`-based routes
   *  further down keep the usual admin-sees-any-row `ownerScope` behavior. */
  private async homeData(kind: IntegrationKind, user: JwtUser) {
    const integration = await this.integrationService.findByKind(kind, user.sub);
    return {
      kind,
      kindLabel: INTEGRATION_KIND_LABELS[kind],
      integration: integration ? { ...integration.toJSON(), canEdit: canEditIntegration(user, integration) } : null,
    };
  }

  @Get('email')
  @Roles('authenticated')
  @RenderX('integration/views/integrationHome', '${kindLabel} provider')
  homeEmail(@Res() _res: Response, @CurrentUser() user: JwtUser) {
    return this.homeData('email', user);
  }

  @Get('llm')
  @Roles('authenticated')
  @RenderX('integration/views/integrationHome', '${kindLabel} provider')
  homeLlm(@Res() _res: Response, @CurrentUser() user: JwtUser) {
    return this.homeData('llm', user);
  }

  private async newFormData(kind: IntegrationKind, user: JwtUser) {
    const existing = await this.integrationService.findByKind(kind, user.sub);
    const types = IntegrationType.forKind(kind);
    return {
      kind,
      kindLabel: INTEGRATION_KIND_LABELS[kind],
      types,
      singleType: types.length === 1,
      existing: existing ? existing.toJSON() : null,
    };
  }

  @Get('email/new')
  @Roles('authenticated')
  @RenderX('integration/views/integrationNew', 'Connect ${kindLabel} provider')
  newFormEmail(@Res() _res: Response, @CurrentUser() user: JwtUser) {
    return this.newFormData('email', user);
  }

  @Get('llm/new')
  @Roles('authenticated')
  @RenderX('integration/views/integrationNew', 'Connect ${kindLabel} provider')
  newFormLlm(@Res() _res: Response, @CurrentUser() user: JwtUser) {
    return this.newFormData('llm', user);
  }

  @Get(':id')
  @Roles('owner')
  @RenderX('integration/views/integrationDetail', '${integration.name}')
  async detail(
    @Res() _res: Response,
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: JwtUser,
    @Query('tested') tested?: string,
    @Query('testError') testError?: string,
  ) {
    const integration = await this.integrationService.findById(id, ownerScope(user));
    return {
      integration: integration.toJSON(),
      kind: integration.type.kind(),
      canEdit: canEditIntegration(user, integration),
      flashSuccess: tested === 'success' ? 'Test succeeded — check your inbox if this is an email integration.' : undefined,
      flashError: testError || undefined,
    };
  }

  @Get(':id/edit')
  @Roles('owner')
  @RenderX('integration/views/integrationEdit', 'Edit – ${integration.name}')
  async editForm(@Res() _res: Response, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    const integration = await this.integrationService.findById(id, ownerScope(user));
    return { integration: integration.toJSON() };
  }

  @Post()
  @Roles('authenticated')
  async create(@Body() body: unknown, @CurrentUser() user: JwtUser, @Res() res: Response) {
    const raw = (body ?? {}) as Record<string, unknown>;
    const parsed = CreateIntegrationSchema.safeParse(raw);
    if (!parsed.success) {
      return res.status(422).json({ errors: parsed.error.flatten().fieldErrors });
    }
    try {
      const integration = await this.integrationService.create({
        ...parsed.data,
        apiKey: stringField(raw, 'apiKey') ?? '',
        ownerId: user.sub,
      });
      res.setHeader('HX-Location', JSON.stringify({ path: `/integrations/${integration.id}`, target: '#main', swap: 'innerHTML' }));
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
    const raw = (body ?? {}) as Record<string, unknown>;
    const parsed = UpdateIntegrationSchema.safeParse(raw);
    if (!parsed.success) {
      return res.status(422).json({ errors: parsed.error.flatten().fieldErrors });
    }
    try {
      const updated = await this.integrationService.update(id, {
        ...parsed.data,
        apiKey: stringField(raw, 'apiKey'),
      }, ownerScope(user));
      res.setHeader('HX-Location', JSON.stringify({ path: `/integrations/${updated.id}`, target: '#main', swap: 'innerHTML' }));
      return res.status(200).send('');
    } catch (e) {
      if (e instanceof BadRequestException) {
        return res.status(422).json({ errors: domainErrorToFields(e) });
      }
      throw e;
    }
  }

  @Post(':id/test')
  @Roles('owner')
  async test(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser, @Res() res: Response) {
    let redirectPath = `/integrations/${id}?tested=success`;
    try {
      await this.integrationTester.test(id, ownerScope(user), user.email);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Test failed';
      redirectPath = `/integrations/${id}?testError=${encodeURIComponent(message)}`;
    }
    res.setHeader('HX-Location', JSON.stringify({ path: redirectPath, target: '#main', swap: 'innerHTML' }));
    return res.status(200).send('');
  }

  @Delete(':id')
  @Roles('owner')
  async delete(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser, @Res() res: Response) {
    await this.integrationService.delete(id, ownerScope(user));
    // Deliberately 200 + empty body, not 204: htmx does not swap content
    // for 204 responses by default, which would leave the deleted card's
    // element in the DOM instead of removing it via hx-swap="outerHTML".
    return res.status(200).send('');
  }
}
