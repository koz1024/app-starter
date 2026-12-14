import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { APP_DB } from '../../../../shared/persistence/PersistenceModule';
import type { AppDb } from '../../../../shared/persistence/db';
import { isDuplicateKeyError } from '../../../../shared/persistence/isDuplicateKeyError';
import { product_provider_refs, type NewProductProviderRefRow } from '../schemas/product_provider_refs';
import { ProductProviderRef } from '../../domain/models/ProductProviderRef';

@Injectable()
export class ProductProviderRefStore {
  constructor(@Inject(APP_DB) private readonly db: AppDb) {}

  /** The provider's product record for one product. */
  async findByKey(providerId: number, productId: number): Promise<ProductProviderRef | null> {
    const rows = await this.db.select().from(product_provider_refs)
      .where(and(
        eq(product_provider_refs.refKey, ProductProviderRef.keyFor(providerId, productId)),
        isNull(product_provider_refs.deletedAt),
      ))
      .limit(1);
    return rows[0] ? this.toModel(rows[0]) : null;
  }

  /** Stores a reference; a second insert of the same `refKey` (a race, a retry) changes nothing. */
  async insertIgnore(row: NewProductProviderRefRow): Promise<void> {
    try {
      await this.db.insert(product_provider_refs).values(row);
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }
  }

  private toModel(row: typeof product_provider_refs.$inferSelect): ProductProviderRef {
    return new ProductProviderRef({
      id: row.id,
      productId: row.productId,
      providerId: row.providerId,
      refKey: row.refKey,
      productReference: row.productReference,
      ownerId: row.ownerId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }
}
