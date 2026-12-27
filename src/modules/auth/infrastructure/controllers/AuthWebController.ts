import {
  Controller,
  Get,
  Post,
  Body,
  Res,
  Query,
  Headers,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod/v4';
import { MIN_PASSWORD_LENGTH } from '../../application/services/PasswordHasher';
import { AuthService } from '../../application/services/AuthService';
import { HomePages } from '../../application/home/HomePages';
import { setAuthCookie, clearAuthCookie } from '../../../../shared/auth/authCookie';
import { MEMBER_HOME } from '../../../../shared/auth/memberHome';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { safeReturnTo } from '../../../../shared/auth/returnTo';
import { RenderX, RenderRedirect, RenderView } from '../../../../shared/ui/render-x.interceptor';
import { appName, appTagline } from '../../../../shared/ui/appIdentity';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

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

@Controller()
@Roles('all')
export class AuthWebController {
  constructor(
    private readonly authService: AuthService,
    private readonly homes: HomePages,
  ) {}

  // A handler with @RenderX declares an (unused) @Res(): the interceptor sends the response.
  @Get()
  @RenderX('auth/views/landing', '${appName}')
  landing(
    @Res() _res: Response,
    @CurrentUser() user?: JwtUser,
    @Query() query: Record<string, unknown> = {},
    @Headers('hx-request') hxRequest?: string,
  ): Promise<RenderView | RenderRedirect> | RenderRedirect | Record<string, unknown> {
    if (user) {
      const page = this.homes.current();
      return page ? page.render(user, query) : new RenderRedirect(MEMBER_HOME);
    }
    // An expired session on an HTMX navigation must reach login, not show the landing page in the shell.
    if (hxRequest === 'true') throw new UnauthorizedException('Authentication required');
    return { appName: appName(), tagline: appTagline() };
  }

  @Get('login')
  loginPage(
    @Res() res: Response,
    @CurrentUser() user?: JwtUser,
    @Query('returnTo') returnTo?: unknown,
    @Query('reason') reason?: unknown,
  ) {
    const safe = safeReturnTo(returnTo);
    if (user) return res.redirect(safe ?? MEMBER_HOME);
    return res.render('auth/views/login', {
      layout: 'layouts/main',
      pageTitle: 'Login',
      returnTo: safe,
      sessionExpired: reason === 'expired',
    });
  }

  @Get('register')
  registerPage(@Res() res: Response, @CurrentUser() user?: JwtUser) {
    if (user) return res.redirect(MEMBER_HOME);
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
      setAuthCookie(res, token);
      return res.redirect(returnTo ?? MEMBER_HOME);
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
        flashError: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
      });
    }
    try {
      const { token } = await this.authService.register(parsed.data);
      setAuthCookie(res, token);
      return res.redirect(MEMBER_HOME);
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
    clearAuthCookie(res);
    return res.redirect('/login');
  }
}
