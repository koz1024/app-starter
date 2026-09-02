import { Injectable, NotFoundException } from '@nestjs/common';
import { __Model__Store } from '../../infrastructure/stores/__Model__Store';
import { __Model__ } from '../../domain/models/__Model__';
import { assertOwnerOrAdmin } from '../../../../shared/auth/assertOwnerOrAdmin';
import type { JwtUser } from '../../../../shared/auth/JwtUser';

export interface Create__Model__Dto {
  name: string;
  ownerId: number;
}

export interface Update__Model__Dto {
  name?: string;
}

@Injectable()
export class __Model__Service {
  private static readonly PAGE_SIZE = 10;
  private static readonly SEARCH_LIMIT = 20;

  constructor(private readonly __model__Store: __Model__Store) {}

  async listAll(): Promise<__Model__[]> {
    return this.__model__Store.findAll();
  }

  async listPaginated(page: number): Promise<{
    items: __Model__[];
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  }> {
    const pageNum = Math.max(1, Math.trunc(page) || 1);
    const { rows, total } = await this.__model__Store.findPaginated(
      (pageNum - 1) * __Model__Service.PAGE_SIZE,
      __Model__Service.PAGE_SIZE,
    );
    return {
      items: rows,
      page: pageNum,
      pageSize: __Model__Service.PAGE_SIZE,
      total,
      totalPages: Math.max(1, Math.ceil(total / __Model__Service.PAGE_SIZE)),
    };
  }

  async search(query: string): Promise<__Model__[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    return this.__model__Store.searchByName(trimmed, __Model__Service.SEARCH_LIMIT);
  }

  async findById(id: number): Promise<__Model__> {
    const __model__ = await this.__model__Store.findById(id);
    if (!__model__) throw new NotFoundException(`__Model__ #${id} not found`);
    return __model__;
  }

  /** Loads the __model__ and enforces that `user` is its owner or an admin. */
  async findEditable(id: number, user: JwtUser): Promise<__Model__> {
    const __model__ = await this.findById(id);
    assertOwnerOrAdmin(user, __model__.ownerId);
    return __model__;
  }

  async create(dto: Create__Model__Dto): Promise<__Model__> {
    return this.__model__Store.create({
      name: dto.name,
      ownerId: dto.ownerId,
    });
  }

  async update(id: number, dto: Update__Model__Dto, user: JwtUser): Promise<__Model__> {
    const existing = await this.findEditable(id, user);

    let updated = existing;
    if (dto.name !== undefined) updated = updated.rename(dto.name);

    const saved = await this.__model__Store.update(id, {
      name: updated.name,
    });

    if (!saved) throw new NotFoundException(`__Model__ #${id} not found after update`);
    return saved;
  }

  async delete(id: number, user: JwtUser): Promise<void> {
    await this.findEditable(id, user); // ensures existence + ownership
    await this.__model__Store.softDelete(id);
  }
}
