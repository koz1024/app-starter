import type { JwtUser } from '../../../../shared/auth/JwtUser';
import { Timezone } from '../../domain/valueObjects/Timezone';
import type { AccountService } from '../services/AccountService';

/** The data of `auth/views/settingsAccount`: on the settings page, and when one of its forms re-reads itself. */
export async function accountSettings(accounts: AccountService, user: JwtUser) {
  const account = await accounts.get(user.sub);
  return {
    account,
    timezones: Timezone.names(account.timezone).map((value) => ({ value, selected: value === account.timezone })),
  };
}
