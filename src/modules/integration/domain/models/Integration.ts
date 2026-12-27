import { IntegrationType } from '../valueObjects/IntegrationType';
import { JsonText } from '../valueObjects/JsonText';

// An owner's connection to a third-party provider (OpenRouter for LLM calls, Resend or
// Mailgun for email). `secret` is the encrypted API key (`SecretBox`-sealed by the service,
// never plaintext at rest) and is deliberately left out of `toJSON()`. `settings` holds the
// rest of the provider's config (from-address, model default, …) — shape depends on `type`,
// see `domain/valueObjects/settings/`.
//
// An owner may have at most one integration per `type.kind()` (`IntegrationService.create`
// enforces it) — there is no "default" to pick among siblings, because there are none.
/** @table(integrations) */
export class Integration {
  readonly id: number;
  /** @min(1) @length(255) @search */
  readonly name: string;
  /** @immutable @sample(OpenRouter) */
  readonly type: IntegrationType;
  /** @text @sample({}) */
  readonly settings: JsonText;
  /** @text @input(none) */
  readonly secret: string;
  /** @input(none) */
  readonly secretHint: string;
  /** @owner @references(auth.User.id) */
  readonly ownerId: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    name: string;
    type: string;
    settings: string;
    secret: string;
    secretHint: string;
    ownerId: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    this.id = params.id;
    this.name = params.name;
    this.type = IntegrationType.fromExisting(params.type);
    this.settings = JsonText.fromExisting(params.settings);
    this.secret = params.secret;
    this.secretHint = params.secretHint;
    this.ownerId = params.ownerId;
    this.createdAt = params.createdAt;
    this.updatedAt = params.updatedAt;
  }

  withUpdates(updates: Partial<{
    name: string;
    settings: string;
    secret: string;
    secretHint: string;
  }>): Integration {
    return new Integration({
      id: this.id,
      name: updates.name ?? this.name,
      type: this.type.toString(),
      settings: updates.settings ?? this.settings.toString(),
      secret: updates.secret ?? this.secret,
      secretHint: updates.secretHint ?? this.secretHint,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: new Date(),
    });
  }

  toJSON() {
    return {
      id: this.id,
      name: this.name,
      type: this.type.toString(),
      settings: this.settings.toJSON(),
      secretHint: this.secretHint,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
