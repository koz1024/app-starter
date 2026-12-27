import { BadRequestException, Body, Controller, Get, HttpCode, Post, Put, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod/v4';
import { AccountService } from '../../application/services/AccountService';
import { MIN_PASSWORD_LENGTH } from '../../application/services/PasswordHasher';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { setAuthCookie } from '../../../../shared/auth/authCookie';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

const ProfileSchema = z.object({
  name: z.string().nullable().optional(),
  timezone: z.string().optional(),
});

const EmailSchema = z.object({
  email: z.string().min(1),
  currentPassword: z.string().optional(),
});

const PasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(MIN_PASSWORD_LENGTH),
});

@Controller('api/account')
@Roles('authenticated')
export class AccountApiController {
  constructor(private readonly accounts: AccountService) {}

  @Get()
  get(@CurrentUser() user: JwtUser) {
    return this.accounts.get(user.sub);
  }

  @Put('profile')
  profile(@Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = ProfileSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    return this.accounts.updateProfile(user.sub, parsed.data);
  }

  @Put('email')
  email(@Body() body: unknown, @CurrentUser() user: JwtUser) {
    const parsed = EmailSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    return this.accounts.changeEmail(user.sub, parsed.data);
  }

  @Put('password')
  @HttpCode(200)
  async password(@Body() body: unknown, @CurrentUser() user: JwtUser, @Res({ passthrough: false }) res: Response) {
    const parsed = PasswordSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten().fieldErrors);
    const { token } = await this.accounts.changePassword(user.sub, parsed.data);
    setAuthCookie(res, token);
    return res.json({ token });
  }

  /** Ends every other session; this one goes on with the returned token. */
  @Post('sign-out-others')
  @HttpCode(200)
  async signOutOthers(@CurrentUser() user: JwtUser, @Res({ passthrough: false }) res: Response) {
    const { token } = await this.accounts.signOutOthers(user.sub);
    setAuthCookie(res, token);
    return res.json({ token });
  }
}
