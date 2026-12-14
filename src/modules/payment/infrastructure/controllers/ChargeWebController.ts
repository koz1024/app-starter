import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ChargeAdminService } from '../../application/services/ChargeAdminService';
import { RefundService } from '../../application/services/RefundService';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { ownerScope } from '../../../../shared/auth/ownerScope';
import { RenderX } from '../../../../shared/ui/render-x.interceptor';
import type { JwtUser } from '../../../../shared/auth/JwtUser';
import { parseRefundTarget } from './formParse';

@Controller('charges')
export class ChargeWebController {
  constructor(
    private readonly chargeAdminService: ChargeAdminService,
    private readonly refundService: RefundService,
  ) {}

  // The unused @Res() tells Nest that @RenderX writes the response itself (see PriceWebController).

  @Get()
  @Roles('authenticated')
  @RenderX('payment/views/chargeList', 'Charges')
  async list(
    @Res() _res: Response,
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
    const filters = {
      status: (status ?? '').trim(),
      email: (email ?? '').trim(),
      from: (from ?? '').trim(),
      to: (to ?? '').trim(),
    };
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== '')).toString();
    return {
      charges: result.rows,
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
  @RenderX('payment/views/chargeDetail', 'Charge #${charge.id}')
  async detail(@Res() _res: Response, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    return this.chargeAdminService.detail(id, ownerScope(user));
  }

  @Post(':id/refund')
  @Roles('owner')
  async refund(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() user: JwtUser,
    @Res() res: Response,
  ) {
    await this.refundService.refundItems(id, parseRefundTarget(body), ownerScope(user));
    res.setHeader('HX-Location', JSON.stringify({ path: `/charges/${id}`, target: '#main', swap: 'innerHTML' }));
    return res.status(200).send('');
  }
}
