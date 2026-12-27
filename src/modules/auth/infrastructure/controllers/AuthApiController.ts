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
import { MIN_PASSWORD_LENGTH } from '../../application/services/PasswordHasher';
import { AuthService } from '../../application/services/AuthService';
import { setAuthCookie, clearAuthCookie } from '../../../../shared/auth/authCookie';
import { Roles } from '../../../../shared/auth/Roles.decorator';

const RegisterSchema = z.object({
  email: z.string().min(1),
  password: z.string().min(MIN_PASSWORD_LENGTH),
  timezone: z.string().optional(),
});

const LoginSchema = z.object({
  email: z.string().min(1),
  password: z.string().min(1),
  timezone: z.string().optional(),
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
    setAuthCookie(res, token);
    return res.json({ token });
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Res({ passthrough: false }) res: Response) {
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const { token } = await this.authService.login(parsed.data);
    setAuthCookie(res, token);
    return res.json({ token });
  }

  @Post('logout')
  @HttpCode(200)
  logout(@Res({ passthrough: false }) res: Response) {
    clearAuthCookie(res);
    return res.json({ ok: true });
  }
}
