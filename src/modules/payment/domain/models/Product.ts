const KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]*$/;
const KEY_MAX_LENGTH = 64;

/** @table(products) */
export class Product {
  readonly id: number;
  /** @length(64) @pattern(^[a-zA-Z][a-zA-Z0-9_]*$) @sample(pro) */
  readonly key: string;
  /** @min(1) @length(255) @search */
  readonly name: string;
  /** @text */
  readonly description: string | null;
  // `<ownerId>:<key>` while the product is live, null once deleted: a unique stand-in for "unique per owner among live products".
  /** @unique @length(80) @input(none) */
  readonly ownerKey: string | null;
  /** @owner @references(auth.User.id) */
  readonly ownerId: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    key: string;
    name: string;
    description: string | null;
    ownerKey: string | null;
    ownerId: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    const key = params.key.trim();
    if (!key) throw new Error('Key is required');
    if (key.length > KEY_MAX_LENGTH) throw new Error(`Key must be at most ${KEY_MAX_LENGTH} characters`);
    if (!KEY_PATTERN.test(key)) {
      throw new Error('Key must start with a letter and contain only letters, digits and underscores');
    }

    this.id = params.id;
    this.key = key;
    this.name = params.name;
    this.description = params.description;
    this.ownerKey = params.ownerKey === null ? null : Product.keyFor(params.ownerId, key);
    this.ownerId = params.ownerId;
    this.createdAt = params.createdAt;
    this.updatedAt = params.updatedAt;
  }

  /** The value of `ownerKey` for a live product. */
  static keyFor(ownerId: number, key: string): string {
    return `${ownerId}:${key}`;
  }

  withUpdates(updates: Partial<{
    key: string;
    name: string;
    description: string | null;
  }>): Product {
    return new Product({
      id: this.id,
      key: updates.key ?? this.key,
      name: updates.name ?? this.name,
      description: updates.description !== undefined ? updates.description : this.description,
      ownerKey: this.ownerKey,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: new Date(),
    });
  }

  toJSON() {
    return {
      id: this.id,
      key: this.key,
      name: this.name,
      description: this.description,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
