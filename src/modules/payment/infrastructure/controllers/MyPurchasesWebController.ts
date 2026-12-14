import { BadGatewayException, Controller, Get, Param, ParseIntPipe, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { PayerService } from '../../application/services/PayerService';
import { BillingPortalService } from '../../application/services/BillingPortalService';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { RenderRedirect, RenderX } from '../../../../shared/ui/render-x.interceptor';
import type { JwtUser } from '../../../../shared/auth/JwtUser';
import { publicBaseUrl } from './publicBaseUrl';

/** The caller's own purchases, across every seller, with cancel/resume and the billing portal. */
@Controller('purchases')
export class MyPurchasesWebController {
  constructor(
    private readonly payer: PayerService,
    private readonly billingPortal: BillingPortalService,
  ) {}

  @Get()
  @Roles('authenticated')
  @RenderX('payment/views/myPurchases', 'My purchases')
  async list(@Res() _res: Response, @CurrentUser() user: JwtUser, @Query('checkout') checkout?: string) {
    const purchases = await this.payer.purchases(user.sub);
    return {
      purchases,
      sellers: [...new Set(purchases.map((p) => p.ownerId))],
      checkoutSucceeded: checkout === 'success',
      checkoutCancelled: checkout === 'cancelled',
    };
  }

  @Post('subscriptions/:id/cancel')
  @Roles('authenticated')
  async cancel(@Res() res: Response, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    await this.payer.cancel(user.sub, id);
    return this.backToList(res);
  }

  @Post('subscriptions/:id/resume')
  @Roles('authenticated')
  async resume(@Res() res: Response, @Param('id', ParseIntPipe) id: number, @CurrentUser() user: JwtUser) {
    await this.payer.resume(user.sub, id);
    return this.backToList(res);
  }

  /** "Manage billing" with one seller: off to the provider's portal, or a page saying there is nothing there yet. */
  @Get('billing/:ownerId')
  @Roles('authenticated')
  @RenderX('payment/views/billingMissing', 'No billing details')
  async billing(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('ownerId', ParseIntPipe) ownerId: number,
    @CurrentUser() user: JwtUser,
  ) {
    try {
      const url = await this.billingPortal.urlFor(user.sub, ownerId, `${publicBaseUrl(req)}/purchases`);
      if (url) return new RenderRedirect(url);
    } catch (error) {
      if (!(error instanceof BadGatewayException)) throw error;
      // A page, not the raw JSON body: the provider refused, so say so and offer the way back.
      res.status(502);
      return { portalFailed: true };
    }
    return { portalFailed: false };
  }

  private backToList(res: Response) {
    res.setHeader('HX-Location', JSON.stringify({ path: '/purchases', target: '#main', swap: 'innerHTML' }));
    return res.status(200).send('');
  }
}
