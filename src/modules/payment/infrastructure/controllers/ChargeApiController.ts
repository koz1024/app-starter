import { Body, Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ChargeAdminService } from '../../application/services/ChargeAdminService';
import { RefundService } from '../../application/services/RefundService';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { ownerScope } from '../../../../shared/auth/ownerScope';
import type { JwtUser } from '../../../../shared/auth/JwtUser';
import { parseRefundTarget } from './formParse';

@Controller('api/charges')
export class ChargeApiController {
  constructor(
    private readonly chargeAdminService: ChargeAdminService,
    private readonly refundService: RefundService,
  ) {}

  @Get()
  @Roles('authenticated')
  async list(
    @CurrentUser() user: JwtUser,
    @Query('status') status?: string,
    @Query('email') email?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
  ) {
    const result = await this.chargeAdminService.list(
      { status, email, from, to, page: parseInt(page ?? '1', 10) || 1 },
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
    return this.chargeAdminService.detail(id, ownerScope(user));
  }

  @Post(':id/refund')
  @Roles('owner')
  async refund(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() user: JwtUser) {
    const charge = await this.refundService.refundItems(id, parseRefundTarget(body), ownerScope(user));
    return charge.toJSON();
  }
}
