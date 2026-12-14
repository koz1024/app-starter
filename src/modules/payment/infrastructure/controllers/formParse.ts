import { BadRequestException } from '@nestjs/common';
import { z } from 'zod/v4';

/** Normalize blank form values to null before Zod parses nullable fields. */
export function emptyToNull(v: unknown): unknown {
  if (v === '' || v === undefined) return null;
  return v;
}

export function optionalNullableString(max = 255) {
  return z.preprocess(emptyToNull, z.string().max(max).nullable().optional());
}

export function optionalNullableId() {
  return z.preprocess(emptyToNull, z.coerce.number().nullable().optional());
}

export function emptyToNullFields(body: unknown, keys: string[]): unknown {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  const next: Record<string, unknown> = { ...(body as Record<string, unknown>) };
  for (const key of keys) {
    if (next[key] === '') next[key] = null;
  }
  return next;
}

export function domainErrorToFields(error: unknown): Record<string, string[]> {
  const message = error instanceof Error ? error.message : 'Invalid input';
  return { form: [message] };
}

/**
 * What a refund request asks for: `{ all: 'true' }` is every remaining item, otherwise `itemIds`
 * (one id, or a list; a form posts a single tick as a scalar). Anything else is a 400.
 */
export function parseRefundTarget(body: unknown): number[] | 'all' {
  const record = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  if (record.all === true || record.all === 'true') return 'all';
  const raw = record.itemIds;
  const list = Array.isArray(raw) ? raw : raw === undefined || raw === null || raw === '' ? [] : [raw];
  const ids = list.map((v) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v));
  if (ids.length === 0 || ids.some((v) => typeof v !== 'number' || !Number.isInteger(v) || v <= 0)) {
    throw new BadRequestException('Choose at least one item to refund');
  }
  return [...new Set(ids as number[])];
}

/** What an owner's cancel asks for: `{ when: 'period_end' | 'now' }`, anything else is a 400. */
export function parseCancelWhen(body: unknown): 'period_end' | 'now' {
  const record = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  if (record.when === 'period_end' || record.when === 'now') return record.when;
  throw new BadRequestException('Choose when to cancel: period_end or now');
}
