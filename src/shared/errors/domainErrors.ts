import { BadRequestException, HttpException } from '@nestjs/common';

/**
 * Domain models and value objects reject bad input by throwing a plain `Error`.
 * The global `WebExceptionFilter` decides only the shape of an error response,
 * never its status, so left alone that is a 500. Run the domain call through
 * this so the caller gets a 400 with the domain's message.
 */
export function asBadRequest<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof HttpException) throw e;
    throw new BadRequestException((e as Error).message);
  }
}

/** Returns the trimmed value, or a 400 when it is blank (Zod's `.min(1)` counts whitespace). */
export function requireText(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new BadRequestException(`${label} must not be empty`);
  return trimmed;
}
