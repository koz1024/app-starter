import { Body, Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { SubscriptionAdminService } from '../../application/services/SubscriptionAdminService';
import { SubscriptionService } from '../../application/services/SubscriptionService';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { ownerScope } from '../../../../shared/auth/ownerScope';
import type { JwtUser } from '../../../../shared/auth/JwtUser';
import { parseCancelWhen } from './formParse';

@Controller('api/subscriptions')
export class SubscriptionApiController {
  constructor(
    private readonly subscriptionAdminService: SubscriptionAdminService,
    private readonly subscriptionService: SubscriptionService,
  ) {}

  @Get()
  @Roles('authenticated')
  async list(@CurrentUser() user: JwtUser, @Query('status') status?: string, @Query('page') page?: string) {
    const result = await this.subscriptionAdminService.list(
      { status, page: parseInt(page ?? '1', 10) || 1 },
      ownerScope(user),
    );
    return {
      items: result.rows,
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      totalPages: result.totalPages,
    };
  }

  @Get(':id')
  @Roles('owner')
  async getById(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    return this.subscriptionAdminService.detail(id, ownerScope(user));
  }

  @Post(':id/cancel')
  @Roles('owner')
  async cancel(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() user: JwtUser) {
    const subscription = await this.subscriptionService.cancel(id, parseCancelWhen(body), { ownerId: ownerScope(user) });
    return { subscription: subscription.toJSON() };
  }
}
