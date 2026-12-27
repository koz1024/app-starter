/** Drops keys whose value is `undefined`, the way Drizzle ignores them in an insert or update. */
export function definedOnly<T extends object>(data: T): { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) as { [K in keyof T]: Exclude<T[K], undefined> };
}
