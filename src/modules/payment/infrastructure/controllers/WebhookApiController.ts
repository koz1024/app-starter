import { Controller, Headers, Post, Req, UnauthorizedException } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { WebhookService } from '../../application/services/WebhookService';

@Controller('api/webhooks')
export class WebhookApiController {
  constructor(private readonly webhookService: WebhookService) {}

  @Post('stripe')
  @Roles('all')
  async stripe(
    @Req() req: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature?: string,
  ) {
    if (!signature) throw new UnauthorizedException('Missing Stripe signature');
    const raw = req.rawBody;
    if (!raw) throw new UnauthorizedException('Missing raw body');
    return this.webhookService.handleStripe(raw, signature);
  }
}
