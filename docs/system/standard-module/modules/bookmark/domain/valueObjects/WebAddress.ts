/** An absolute http(s) address. */
export class WebAddress {
  private constructor(private readonly value: string) {}

  /** For new input: checks and normalises it. */
  static create(raw: string): WebAddress {
    let url: URL;
    try {
      url = new URL(raw.trim());
    } catch {
      throw new Error('The address must be a full URL, e.g. https://example.com');
    }
    // Views put the address in an `href`, so `javascript:` and the like must never get in.
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('The address must start with http:// or https://');
    return new WebAddress(url.toString());
  }

  /** For a stored value: never throws, so a row saved under older rules still loads. */
  static fromExisting(raw: string): WebAddress {
    return new WebAddress(raw);
  }

  get host(): string {
    return URL.canParse(this.value) ? new URL(this.value).host : this.value;
  }

  toString(): string {
    return this.value;
  }
}
