import { WebAddress } from '../valueObjects/WebAddress';

/** @table(bookmarks) */
export class Bookmark {
  readonly id: number;
  /** @min(1) @length(255) @search */
  readonly title: string;
  /** @length(2048) @sample(https://example.com/) */
  readonly url: WebAddress;
  /** @text @max(5000) */
  readonly description: string | null;
  /** @default(false) */
  readonly pinned: boolean;
  /** @owner @references(auth.User.id) */
  readonly ownerId: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    title: string;
    url: string;
    description: string | null;
    pinned: boolean;
    ownerId: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    this.id = params.id;
    this.title = params.title;
    this.url = WebAddress.fromExisting(params.url);
    this.description = params.description;
    this.pinned = params.pinned;
    this.ownerId = params.ownerId;
    this.createdAt = params.createdAt;
    this.updatedAt = params.updatedAt;
  }

  /** Applies the rules to the input for a new bookmark and returns what to store. */
  static prepare(input: { title: string; url: string; description?: string | null; pinned?: boolean }) {
    return {
      title: cleanTitle(input.title),
      url: WebAddress.create(input.url).toString(),
      description: input.description ?? null,
      pinned: input.pinned ?? false,
    };
  }

  /** `undefined` leaves a field alone, `null` clears it. */
  withUpdates(changes: { title?: string; url?: string; description?: string | null; pinned?: boolean }): Bookmark {
    return new Bookmark({
      id: this.id,
      title: changes.title === undefined ? this.title : cleanTitle(changes.title),
      url: changes.url === undefined ? this.url.toString() : WebAddress.create(changes.url).toString(),
      description: changes.description === undefined ? this.description : changes.description,
      pinned: changes.pinned ?? this.pinned,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: new Date(),
    });
  }

  toJSON() {
    return {
      id: this.id,
      title: this.title,
      url: this.url.toString(),
      host: this.url.host,
      description: this.description,
      pinned: this.pinned,
      ownerId: this.ownerId,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}

function cleanTitle(raw: string): string {
  const title = raw.trim();
  if (!title) throw new Error('Title must not be empty');
  return title;
}
