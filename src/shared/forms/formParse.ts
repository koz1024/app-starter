/**
 * Helpers for turning a posted HTML form into what a generated `…FormSchema` expects.
 *
 * A blank `<input>` or `<select>` posts `''`. For a nullable number field the generated
 * `z.coerce.number().nullable()` turns that `''` into `0`, not `null`, so a blank
 * "none" choice would save as id `0`. Run nullable fields through these first.
 */

/** Normalize a blank form value to `null` before Zod parses a nullable field. */
export function emptyToNull(v: unknown): unknown {
  if (v === '' || v === undefined) return null;
  return v;
}

/**
 * For updates: a key that is present but blank becomes `null` (clear it), and an absent key
 * stays `undefined` (leave it alone). `emptyToNull(undefined)` is `null`, so using it on a
 * partial update would wipe every field the request didn't mention.
 */
export function blankToNullIfPresent(body: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(body, key) ? emptyToNull(body[key]) : undefined;
}

/**
 * A multi-select or checkbox group posted as ids: one value arrives as a scalar, several as
 * a list. Returns the positive integers and drops everything else.
 */
export function parseIdList(raw: unknown): number[] {
  if (raw === undefined || raw === null || raw === '') return [];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0);
}

/** A `?pageId=3` style query value: a number, or `undefined` when absent or not a positive integer. */
export function parseOptionalId(raw: unknown): number | undefined {
  const n = Number(raw);
  return raw !== undefined && raw !== '' && Number.isInteger(n) && n > 0 ? n : undefined;
}

/**
 * A checkbox posts a value only when ticked, so the forms put a hidden `false` before it: that
 * tells "unticked" from "not in this form". Both arrive under one name as a list, and the last
 * one (the checkbox, when ticked) wins. Used by the generated `…FormSchema`s.
 */
export function toBoolean(v: unknown): boolean {
  const value = Array.isArray(v) ? v[v.length - 1] : v;
  return value === 'on' || value === 'true' || value === true;
}
