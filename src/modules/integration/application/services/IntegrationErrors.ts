import { NotFoundException } from '@nestjs/common';
import type { IntegrationKind } from '../../domain/valueObjects/IntegrationKind';

const LABELS: Record<IntegrationKind, string> = { llm: 'LLM', email: 'email' };
const NAV_LABELS: Record<IntegrationKind, string> = { llm: 'LLM provider', email: 'Email provider' };

/** Thrown by `IntegrationResolver` when a caller asks for a kind that has no explicit id,
 *  no owner integration, and no platform default configured. */
export class IntegrationNotConfiguredError extends NotFoundException {
  readonly kind: IntegrationKind;

  constructor(kind: IntegrationKind) {
    super(`No ${LABELS[kind]} integration configured — add one under Settings → ${NAV_LABELS[kind]}`);
    this.kind = kind;
  }
}
