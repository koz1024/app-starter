import {
  Controller,
  Post,
  Body,
  Res,
  HttpCode,
  BadRequestException,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod/v4';
import { AuthService } from '../../application/services/AuthService';
import { Roles } from '../../../../shared/auth/Roles.decorator';

const RegisterSchema = z.object({
  email: z.string().min(1),
  password: z.string().min(8),
});

const LoginSchema = z.object({
  email: z.string().min(1),
  password: z.string().min(1),
});

@Controller('api/auth')
@Roles('all')
export class AuthApiController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  async register(@Body() body: unknown, @Res({ passthrough: false }) res: Response) {
    const parsed = RegisterSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const { token } = await this.authService.register(parsed.data);
    this.setAuthCookie(res, token);
    return res.json({ token });
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Res({ passthrough: false }) res: Response) {
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const { token } = await this.authService.login(parsed.data);
    this.setAuthCookie(res, token);
    return res.json({ token });
  }

  @Post('logout')
  @HttpCode(200)
  logout(@Res({ passthrough: false }) res: Response) {
    res.clearCookie('access_token');
    return res.json({ ok: true });
  }

  private setAuthCookie(res: Response, token: string) {
    res.cookie('access_token', token, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
      secure: process.env.NODE_ENV === 'production',
    });
  }
}
