import { Injectable } from '@nestjs/common';
import { ProductStore } from '../../infrastructure/stores/ProductStore.js';
import type { Product } from '../../domain/models/Product.js';

/** Read model other modules get instead of the `Product` entity. */
export type ProductView = ReturnType<Product['toJSON']>;

/** Read-only product lookups for other modules (via `public.ts`). */
@Injectable()
export class ProductQuery {
  constructor(private readonly productStore: ProductStore) {}

  /** The owner's non-deleted products (`undefined` lists everyone's). */
  async listViews(ownerId?: number): Promise<ProductView[]> {
    const products = await this.productStore.findAll(ownerId);
    return products.map((p) => p.toJSON());
  }

  /** The non-deleted products among `ids`, whoever owns them. */
  async findViewsByIds(ids: number[]): Promise<ProductView[]> {
    const products = await this.productStore.findByIds(ids);
    return products.map((p) => p.toJSON());
  }
}
