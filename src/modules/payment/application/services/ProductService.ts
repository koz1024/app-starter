import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ProductStore } from '../../infrastructure/stores/ProductStore';
import { PriceStore } from '../../infrastructure/stores/PriceStore';
import { isDuplicateKeyError } from '../../../../shared/persistence/isDuplicateKeyError';
import { asBadRequest, requireText } from '../../../../shared/errors/domainErrors';
import { Product } from '../../domain/models/Product';

export interface CreateProductDto {
  key: string;
  name: string;
  description?: string | null;
  ownerId: number;
}

export interface UpdateProductDto {
  key?: string;
  name?: string;
  description?: string | null;
}

@Injectable()
export class ProductService {
  private static readonly PAGE_SIZE = 10;
  private static readonly SEARCH_LIMIT = 20;

  constructor(
    private readonly productStore: ProductStore,
    private readonly priceStore: PriceStore,
  ) {}

  async listAll(ownerId?: number): Promise<Product[]> {
    return this.productStore.findAll(ownerId);
  }

  async listPaginated(page: number, ownerId?: number): Promise<{
    items: Product[];
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  }> {
    const pageNum = Math.max(1, Math.trunc(page) || 1);
    const { rows, total } = await this.productStore.findPaginated(
      (pageNum - 1) * ProductService.PAGE_SIZE,
      ProductService.PAGE_SIZE,
      ownerId,
    );
    return {
      items: rows,
      page: pageNum,
      pageSize: ProductService.PAGE_SIZE,
      total,
      totalPages: Math.max(1, Math.ceil(total / ProductService.PAGE_SIZE)),
    };
  }

  async search(query: string, ownerId?: number): Promise<Product[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    return this.productStore.searchByName(trimmed, ProductService.SEARCH_LIMIT, ownerId);
  }

  async findById(id: number, ownerId?: number): Promise<Product> {
    const product = await this.productStore.findById(id, ownerId);
    if (!product) throw new NotFoundException(`Product #${id} not found`);
    return product;
  }

  async findByIds(ids: number[], ownerId?: number): Promise<Product[]> {
    return this.productStore.findByIds(ids, ownerId);
  }

  async create(dto: CreateProductDto): Promise<Product> {
    const name = requireText(dto.name, 'Name');
    const description = blankToNull(dto.description);
    const checked = asBadRequest(() => new Product({
      id: 0,
      key: dto.key,
      name,
      description,
      ownerKey: '',
      ownerId: dto.ownerId,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    await this.assertKeyFree(dto.ownerId, checked.key);
    try {
      return await this.productStore.create({
        key: checked.key,
        name,
        description,
        ownerKey: checked.ownerKey,
        ownerId: dto.ownerId,
      });
    } catch (e) {
      // Two creates that raced past the pre-check: the unique index on `ownerKey` lets one through.
      throw isDuplicateKeyError(e) ? this.keyTaken(checked.key) : e;
    }
  }

  async update(id: number, dto: UpdateProductDto, ownerId?: number): Promise<Product> {
    const existing = await this.findById(id, ownerId);
    const name = dto.name !== undefined ? requireText(dto.name, 'Name') : undefined;
    const updated = asBadRequest(() => existing.withUpdates({
      key: dto.key,
      name,
      description: dto.description !== undefined ? blankToNull(dto.description) : undefined,
    }));
    if (updated.key !== existing.key) await this.assertKeyFree(existing.ownerId, updated.key, id);

    let saved: Product | null;
    try {
      saved = await this.productStore.update(id, {
        key: updated.key,
        name: updated.name,
        description: updated.description,
        ownerKey: updated.ownerKey,
      }, ownerId);
    } catch (e) {
      throw isDuplicateKeyError(e) ? this.keyTaken(updated.key) : e;
    }

    if (!saved) throw new NotFoundException(`Product #${id} not found after update`);
    return saved;
  }

  async delete(id: number, ownerId?: number): Promise<void> {
    await this.findById(id, ownerId);
    const prices = await this.priceStore.countByProductId(id);
    if (prices > 0) {
      throw new ConflictException(`This product still has ${prices} price(s); move them to another product first`);
    }
    await this.productStore.softDelete(id, ownerId);
  }

  private async assertKeyFree(ownerId: number, key: string, exceptId?: number): Promise<void> {
    const taken = await this.productStore.findByOwnerAndKey(ownerId, key);
    if (taken && taken.id !== exceptId) {
      throw this.keyTaken(key);
    }
  }

  private keyTaken(key: string): ConflictException {
    return new ConflictException(`You already have a product with the key "${key}"`);
  }
}

function blankToNull(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  return value.trim() === '' ? null : value;
}
