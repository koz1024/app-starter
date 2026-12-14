import type { IntegrationKind } from './IntegrationKind';

const KIND_BY_TYPE = {
  OpenRouter: 'llm',
  Resend: 'email',
  Mailgun: 'email',
} as const satisfies Record<string, IntegrationKind>;

const ALLOWED = Object.keys(KIND_BY_TYPE) as (keyof typeof KIND_BY_TYPE)[];

export class IntegrationType {
  private constructor(private readonly value: (typeof ALLOWED)[number]) {}

  static create(raw: string): IntegrationType {
    const trimmed = raw.trim();
    if (!(ALLOWED as readonly string[]).includes(trimmed)) {
      throw new Error(`Invalid integration type: ${raw}`);
    }
    return new IntegrationType(trimmed as (typeof ALLOWED)[number]);
  }

  static fromExisting(raw: string): IntegrationType {
    return IntegrationType.create(raw);
  }

  /** Every type this app knows how to talk to, for a `<select>`. */
  static all(): readonly string[] {
    return ALLOWED;
  }

  /** The types that satisfy a given kind, e.g. `'email'` -> `['Resend', 'Mailgun']`. */
  static forKind(kind: IntegrationKind): readonly string[] {
    return ALLOWED.filter((type) => KIND_BY_TYPE[type] === kind);
  }

  toString(): string {
    return this.value;
  }

  kind(): IntegrationKind {
    return KIND_BY_TYPE[this.value];
  }
}
