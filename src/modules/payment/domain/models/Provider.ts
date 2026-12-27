import { ProviderType } from '../valueObjects/ProviderType';
import { JsonText } from '../valueObjects/JsonText';

// `config` holds only non-secret settings. The keys (`secretKey`, `webhookSecret`) live in `secret`,
// sealed together with `SecretBox` as one JSON object, and are never part of `toJSON()`;
// `secretHint` is the masked tail of `secretKey`, safe to show. Read keys through `ProviderCredentials`.
/** @table(payment_providers) */
export class Provider {
  readonly id: number;
  /** @min(1) @length(255) @search */
  readonly name: string;
  /** @default(Stripe) */
  readonly type: ProviderType;
  /** @text @sample({}) */
  readonly config: JsonText;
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
    config: string;
    secret: string;
    secretHint: string;
    ownerId: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    this.id = params.id;
    this.name = params.name;
    this.type = ProviderType.fromExisting(params.type);
    this.config = JsonText.fromExisting(params.config);
    this.secret = params.secret;
    this.secretHint = params.secretHint;
    this.ownerId = params.ownerId;
    this.createdAt = params.createdAt;
    this.updatedAt = params.updatedAt;
  }

  withUpdates(updates: Partial<{
    name: string;
    type: string;
    config: string;
    secret: string;
    secretHint: string;
  }>): Provider {
    return new Provider({
      id: this.id,
      name: updates.name ?? this.name,
      type: updates.type ?? this.type.toString(),
      config: updates.config ?? this.config.toString(),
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
      config: this.config.toJSON(),
      secretHint: this.secretHint,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
