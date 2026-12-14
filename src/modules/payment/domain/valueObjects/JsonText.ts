export class JsonText {
  private readonly raw: string;

  private constructor(raw: string) {
    this.raw = raw;
  }

  static create(raw: string): JsonText {
    const trimmed = raw.trim();
    if (!trimmed) return new JsonText('{}');
    try {
      JSON.parse(trimmed);
    } catch {
      throw new Error('Invalid JSON');
    }
    return new JsonText(trimmed);
  }

  static fromExisting(raw: string): JsonText {
    return JsonText.create(raw);
  }

  toString(): string {
    return this.raw;
  }

  toJSON(): unknown {
    return JSON.parse(this.raw);
  }
}
