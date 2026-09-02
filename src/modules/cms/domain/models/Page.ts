import { Slug } from '../valueObjects/Slug';

export class Page {
  readonly id: number;
  readonly slug: Slug;
  readonly title: string;
  readonly content: string;
  readonly published: boolean;
  readonly authorId: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  constructor(params: {
    id: number;
    slug: string;
    title: string;
    content: string;
    published: boolean;
    authorId: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    this.id = params.id;
    this.slug = Slug.fromExisting(params.slug);
    this.title = params.title;
    this.content = params.content;
    this.published = params.published;
    this.authorId = params.authorId;
    this.createdAt = params.createdAt;
    this.updatedAt = params.updatedAt;
  }

  publish(): Page {
    return this.with({ published: true });
  }

  unpublish(): Page {
    return this.with({ published: false });
  }

  rename(newTitle: string): Page {
    if (!newTitle.trim()) throw new Error('Title must not be empty');
    return this.with({ title: newTitle.trim() });
  }

  private with(overrides: Partial<{
    slug: string;
    title: string;
    content: string;
    published: boolean;
  }>): Page {
    return new Page({
      id: this.id,
      slug: overrides.slug ?? this.slug.toString(),
      title: overrides.title ?? this.title,
      content: overrides.content ?? this.content,
      published: overrides.published ?? this.published,
      authorId: this.authorId,
      createdAt: this.createdAt,
      updatedAt: new Date(),
    });
  }

  toJSON() {
    return {
      id: this.id,
      slug: this.slug.toString(),
      title: this.title,
      content: this.content,
      published: this.published,
      authorId: this.authorId,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    };
  }
}
