/** The app's name as shown in the layout, the landing page and vendors' dashboards: `APP_NAME`, else "App". */
export function appName(): string {
  return process.env.APP_NAME?.trim() || 'App';
}

/** The line under the name on the landing page: `APP_TAGLINE`, or `null` when unset or blank. */
export function appTagline(): string | null {
  return process.env.APP_TAGLINE?.trim() || null;
}
