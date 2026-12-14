export class __Model__ {
  readonly id: number;
  /** @min(1) @length(255) @search */
  readonly name: string;
  /** @owner @references(auth.User.id) */
  readonly ownerId: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    name: string;
    ownerId: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    this.id = params.id;
    this.name = params.name;
    this.ownerId = params.ownerId;
    this.createdAt = params.createdAt;
    this.updatedAt = params.updatedAt;
  }

  rename(newName: string): __Model__ {
    if (!newName.trim()) throw new Error('Name must not be empty');
    return this.with({ name: newName.trim() });
  }

  private with(overrides: Partial<{
    name: string;
  }>): __Model__ {
    return new __Model__({
      id: this.id,
      name: overrides.name ?? this.name,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: new Date(),
    });
  }

  toJSON() {
    return {
      id: this.id,
      name: this.name,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
