import { BadRequestException, Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod/v4';
import { PayerService } from '../../application/services/PayerService';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import type { JwtUser } from '../../../../shared/auth/JwtUser';
import { publicBaseUrl } from './publicBaseUrl';

const CheckoutSchema = z.object({
  priceId: z.number().int().positive(),
  addOnPriceIds: z.array(z.number().int().positive()).max(10).optional(),
});

const OneClickSchema = z.object({
  priceId: z.number().int().positive(),
});

/** How a logged-in user buys: the payer is always the caller. */
@Controller('api/payments')
export class PayerApiController {
  constructor(private readonly payer: PayerService) {}

  /** Starts a provider Checkout for a price (and optional one-time add-ons of the same seller); answers its URL. */
  @Post('checkout')
  @Roles('authenticated')
  @HttpCode(200)
  async checkout(@Body() body: unknown, @CurrentUser() user: JwtUser, @Req() req: Request) {
    const parsed = CheckoutSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const base = publicBaseUrl(req);
    return this.payer.checkout(user.sub, {
      ...parsed.data,
      successUrl: `${base}/purchases?checkout=success`,
      cancelUrl: `${base}/purchases?checkout=cancelled`,
    });
  }

  /**
   * Charges the card the caller saved on an earlier Checkout with this price's seller. `paid`, or
   * `needs_checkout` with a reason when there is no saved card or the bank wants the customer present.
   */
  @Post('one-click')
  @Roles('authenticated')
  @HttpCode(200)
  async oneClick(@Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = OneClickSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    return this.payer.chargeOneClick(user.sub, parsed.data.priceId);
  }
}
