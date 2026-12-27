import { Body, Controller, Get, Post, Put, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod/v4';
import { AccountService, type AccountView } from '../../application/services/AccountService';
import { MIN_PASSWORD_LENGTH } from '../../application/services/PasswordHasher';
import { accountSettings } from '../../application/settings/accountSettings';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { setAuthCookie } from '../../../../shared/auth/authCookie';
import { RenderX } from '../../../../shared/ui/render-x.interceptor';
import { triggerEvents } from '../../../../shared/ui/hxResponses';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

const ProfileSchema = z.object({
  name: z.string().optional(),
  timezone: z.string().optional(),
});

const EmailSchema = z.object({
  email: z.string().trim().min(1, 'Email is required.'),
  currentPassword: z.string().optional(),
});

const PasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.'),
  newPassword: z.string().min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`),
  repeatPassword: z.string(),
});

/** What the navigation (components/nav.hbs) shows of the user, for its update without a reload. */
function shown(account: AccountView) {
  return { label: account.name || account.email, email: account.email };
}

// The forms use hx-swap="none": success is an empty 200 with a notice and an event, on which the
// saved form re-reads itself (GET), so the page is never reloaded.
// A wrong current password is a 400 from the service, never a 401 (HTMX would go to login).
@Controller('settings/account')
@Roles('authenticated')
export class AccountWebController {
  constructor(private readonly accounts: AccountService) {}

  /** The account group alone. */
  @Get()
  @RenderX('auth/views/settingsAccount', 'Settings')
  async group(@Res() _res: Response, @CurrentUser() user: JwtUser) {
    return accountSettings(this.accounts, user);
  }

  @Put('profile')
  async profile(@Body() body: unknown, @CurrentUser() user: JwtUser, @Res() res: Response) {
    const parsed = ProfileSchema.safeParse(body);
    if (!parsed.success) return res.status(422).json({ errors: parsed.error.flatten().fieldErrors });
    // The name is always sent (blank clears it); a blank timezone means "unchanged".
    const account = await this.accounts.updateProfile(user.sub, {
      name: parsed.data.name ?? null,
      timezone: parsed.data.timezone?.trim() || undefined,
    });
    triggerEvents(res, [{ name: 'account-profile-saved', detail: shown(account) }], 'Profile saved.');
    return res.status(200).send('');
  }

  @Put('email')
  async email(@Body() body: unknown, @CurrentUser() user: JwtUser, @Res() res: Response) {
    const parsed = EmailSchema.safeParse(body);
    if (!parsed.success) return res.status(422).json({ errors: parsed.error.flatten().fieldErrors });
    const account = await this.accounts.changeEmail(user.sub, parsed.data);
    triggerEvents(res, [{ name: 'account-email-saved', detail: shown(account) }], 'Email saved.');
    return res.status(200).send('');
  }

  @Put('password')
  async password(@Body() body: unknown, @CurrentUser() user: JwtUser, @Res() res: Response) {
    const parsed = PasswordSchema.safeParse(body);
    const errors: Record<string, string[]> = parsed.success ? {} : parsed.error.flatten().fieldErrors;
    if (parsed.success && parsed.data.newPassword !== parsed.data.repeatPassword) {
      errors.repeatPassword = ["The passwords don't match."];
    }
    if (!parsed.success || Object.keys(errors).length > 0) return res.status(422).json({ errors });
    const { token } = await this.accounts.changePassword(user.sub, parsed.data);
    setAuthCookie(res, token);
    triggerEvents(res, ['account-password-saved'], 'Password changed. Other devices were signed out.');
    return res.status(200).send('');
  }

  @Post('sign-out-others')
  async signOutOthers(@CurrentUser() user: JwtUser, @Res() res: Response) {
    const { token } = await this.accounts.signOutOthers(user.sub);
    setAuthCookie(res, token);
    triggerEvents(res, [], 'Other devices were signed out.');
    return res.status(200).send('');
  }
}
