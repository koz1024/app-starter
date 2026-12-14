import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { SubscriptionAdminService } from '../../application/services/SubscriptionAdminService';
import { SubscriptionService } from '../../application/services/SubscriptionService';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { ownerScope } from '../../../../shared/auth/ownerScope';
import { RenderX } from '../../../../shared/ui/render-x.interceptor';
import type { JwtUser } from '../../../../shared/auth/JwtUser';
import { parseCancelWhen } from './formParse';

@Controller('subscriptions')
export class SubscriptionWebController {
  constructor(
    private readonly subscriptionAdminService: SubscriptionAdminService,
    private readonly subscriptionService: SubscriptionService,
  ) {}

  // The unused @Res() tells Nest that @RenderX writes the response itself (see PriceWebController).

  @Get()
  @Roles('authenticated')
  @RenderX('payment/views/subscriptionList', 'Subscriptions')
  async list(@Res() _res: Response, @CurrentUser() user: JwtUser, @Query('status') status?: string, @Query('page') page?: string) {
    const result = await this.subscriptionAdminService.list(
      { status, page: parseInt(page ?? '1', 10) || 1 },
      ownerScope(user),
    );
    const filters = { status: (status ?? '').trim() };
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== '')).toString();
    return {
      subscriptions: result.rows,
      filters,
      pagination: {
        page: result.page,
        totalPages: result.totalPages,
        hasPrev: result.page > 1,
        hasNext: result.page < result.totalPages,
        prevPage: result.page - 1,
        nextPage: result.page + 1,
        query: qs ? `${qs}&` : '',
      },
    };
  }

  @Get(':id')
  @Roles('owner')
  @RenderX('payment/views/subscriptionDetail', 'Subscription #${subscription.id}')
  async detail(@Res() _res: Response, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    return this.subscriptionAdminService.detail(id, ownerScope(user));
  }

  @Post(':id/cancel')
  @Roles('owner')
  async cancel(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() user: JwtUser,
    @Res() res: Response,
  ) {
    await this.subscriptionService.cancel(id, parseCancelWhen(body), { ownerId: ownerScope(user) });
    res.setHeader('HX-Location', JSON.stringify({ path: `/subscriptions/${id}`, target: '#main', swap: 'innerHTML' }));
    return res.status(200).send('');
  }
}
