import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PageStore } from '../../infrastructure/stores/PageStore';
import { Page } from '../../domain/models/Page';
import { Slug } from '../../domain/valueObjects/Slug';
import { assertOwnerOrAdmin } from '../../../../shared/auth/assertOwnerOrAdmin';
import { cleanHtml } from '../../../../shared/html/richText';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

export interface CreatePageDto {
  title: string;
  content: string;
  published?: boolean;
  authorId: number;
}

export interface UpdatePageDto {
  title?: string;
  content?: string;
  published?: boolean;
}

@Injectable()
export class PageService {
  private static readonly PAGE_SIZE = 10;
  private static readonly SEARCH_LIMIT = 20;

  constructor(private readonly pageStore: PageStore) {}

  async listAll(): Promise<Page[]> {
    return this.pageStore.findAll();
  }

  async listPaginated(page: number): Promise<{
    items: Page[];
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  }> {
    const pageNum = Math.max(1, Math.trunc(page) || 1);
    const { rows, total } = await this.pageStore.findPaginated(
      (pageNum - 1) * PageService.PAGE_SIZE,
      PageService.PAGE_SIZE,
    );
    return {
      items: rows,
      page: pageNum,
      pageSize: PageService.PAGE_SIZE,
      total,
      totalPages: Math.max(1, Math.ceil(total / PageService.PAGE_SIZE)),
    };
  }

  async search(query: string): Promise<Page[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    return this.pageStore.searchByTitle(trimmed, PageService.SEARCH_LIMIT);
  }

  async findById(id: number): Promise<Page> {
    const page = await this.pageStore.findById(id);
    if (!page) throw new NotFoundException(`Page #${id} not found`);
    return page;
  }

  async findBySlug(slug: string): Promise<Page> {
    const page = await this.pageStore.findBySlug(slug);
    if (!page) throw new NotFoundException(`Page "${slug}" not found`);
    return page;
  }

  /** Loads the page and enforces that `user` is its author or an admin. */
  async findEditable(id: number, user: JwtUser): Promise<Page> {
    const page = await this.findById(id);
    assertOwnerOrAdmin(user, page.authorId);
    return page;
  }

  async create(dto: CreatePageDto): Promise<Page> {
    let slug: Slug;
    try {
      slug = Slug.create(dto.title);
    } catch {
      throw new BadRequestException('Could not generate a valid slug from the title');
    }

    const existing = await this.pageStore.findBySlug(slug.toString());
    if (existing) throw new ConflictException(`A page with slug "${slug}" already exists`);

    return this.pageStore.create({
      slug: slug.toString(),
      title: dto.title,
      content: this.safeContent(dto.content),
      published: dto.published ?? false,
      authorId: dto.authorId,
    });
  }

  async update(id: number, dto: UpdatePageDto, user: JwtUser): Promise<Page> {
    const existing = await this.findEditable(id, user);

    let updatedPage = existing;
    if (dto.title !== undefined) updatedPage = updatedPage.rename(dto.title);
    if (dto.published === true)  updatedPage = updatedPage.publish();
    if (dto.published === false) updatedPage = updatedPage.unpublish();

    const updated = await this.pageStore.update(id, {
      title: updatedPage.title,
      content: dto.content === undefined ? existing.content : this.safeContent(dto.content),
      published: updatedPage.published,
    });

    if (!updated) throw new NotFoundException(`Page #${id} not found after update`);
    return updated;
  }

  async delete(id: number, user: JwtUser): Promise<void> {
    await this.findEditable(id, user); // ensures existence + ownership
    await this.pageStore.softDelete(id);
  }

  /** The detail view prints the content as HTML, so only an allow-list of it is stored. */
  private safeContent(html: string): string {
    const content = cleanHtml(html);
    if (!content.trim()) throw new BadRequestException('Content must not be empty');
    return content;
  }
}
