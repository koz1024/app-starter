import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { SettingsGroups } from '../../application/settings/SettingsGroups';
import { Roles } from '../../../../shared/auth/Roles.decorator';
import { CurrentUser } from '../../../../shared/auth/CurrentUser.decorator';
import { RenderX, promisifiedRender, toViewUser } from '../../../../shared/ui/render-x.interceptor';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

@Controller('settings')
export class SettingsWebController {
  constructor(private readonly groups: SettingsGroups) {}

  // Every group is rendered here, on the server: its view is known only at run time, and both
  // render paths (full page and HTMX) then get the same ready HTML.
  @Get()
  @Roles('authenticated')
  @RenderX('auth/views/settings', 'Settings')
  async page(@Res() res: Response, @CurrentUser() user: JwtUser) {
    const groups = [];
    for (const group of this.groups.all()) {
      const data = await group.data(user);
      const html = await promisifiedRender(res, group.view, { ...data, user: toViewUser(user), layout: false });
      groups.push({ key: group.key, title: group.title, html });
    }
    return { groups, showTabs: groups.length > 1 };
  }
}
