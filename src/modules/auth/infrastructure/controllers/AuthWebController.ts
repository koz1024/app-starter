import {
  Controller,
  Get,
  Post,
  Body,
  Res,
  Query,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod/v4';
import { AuthService } from '../../application/services/AuthService';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { safeReturnTo } from '../../../../shared/auth/returnTo';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

const RegisterSchema = z.object({
  email: z.string().min(1),
  password: z.string().min(8),
});

const LoginSchema = z.object({
  email: z.string().min(1),
  password: z.string().min(1),
});

@Controller()
@Roles('all')
export class AuthWebController {
  constructor(private readonly authService: AuthService) {}

  @Get('login')
  loginPage(
    @Res() res: Response,
    @CurrentUser() user?: JwtUser,
    @Query('returnTo') returnTo?: unknown,
    @Query('reason') reason?: unknown,
  ) {
    const safe = safeReturnTo(returnTo);
    if (user) return res.redirect(safe ?? '/pages');
    return res.render('auth/views/login', {
      layout: 'layouts/main',
      pageTitle: 'Login',
      returnTo: safe,
      sessionExpired: reason === 'expired',
    });
  }

  @Get('register')
  registerPage(@Res() res: Response, @CurrentUser() user?: JwtUser) {
    if (user) return res.redirect('/pages');
    return res.render('auth/views/register', { layout: 'layouts/main', pageTitle: 'Register' });
  }

  @Post('login')
  async loginSubmit(@Body() body: unknown, @Res() res: Response) {
    const returnTo = safeReturnTo((body as Record<string, unknown> | null | undefined)?.returnTo);
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) {
      return res.render('auth/views/login', {
        layout: 'layouts/main',
        pageTitle: 'Login',
        formData: body,
        returnTo,
        flashError: 'Please enter a valid email and password.',
      });
    }
    try {
      const { token } = await this.authService.login(parsed.data);
      this.setAuthCookie(res, token);
      return res.redirect(returnTo ?? '/pages');
    } catch (err) {
      if (!(err instanceof UnauthorizedException)) throw err;
      return res.render('auth/views/login', {
        layout: 'layouts/main',
        pageTitle: 'Login',
        formData: body,
        returnTo,
        flashError: 'Invalid credentials.',
      });
    }
  }

  @Post('register')
  async registerSubmit(@Body() body: unknown, @Res() res: Response) {
    const parsed = RegisterSchema.safeParse(body);
    if (!parsed.success) {
      return res.render('auth/views/register', {
        layout: 'layouts/main',
        pageTitle: 'Register',
        formData: body,
        flashError: 'Password must be at least 8 characters.',
      });
    }
    try {
      const { token } = await this.authService.register(parsed.data);
      this.setAuthCookie(res, token);
      return res.redirect('/pages');
    } catch (err) {
      if (!(err instanceof HttpException)) throw err;
      return res.render('auth/views/register', {
        layout: 'layouts/main',
        pageTitle: 'Register',
        formData: body,
        flashError: err.message,
      });
    }
  }

  @Post('auth/logout')
  logout(@Res() res: Response) {
    res.clearCookie('access_token');
    return res.redirect('/login');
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
