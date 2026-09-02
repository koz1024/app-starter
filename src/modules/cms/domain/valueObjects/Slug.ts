export class Slug {
  private readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): Slug {
    const slugified = raw
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');

    if (!slugified || slugified.length < 2) {
      throw new Error(`Cannot create a valid slug from: "${raw}"`);
    }
    return new Slug(slugified);
  }

  static fromExisting(value: string): Slug {
    return new Slug(value);
  }

  toString(): string {
    return this.value;
  }
}
