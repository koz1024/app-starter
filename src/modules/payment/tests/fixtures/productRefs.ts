import { ProductProviderRef } from '../../domain/models/ProductProviderRef';
import { FakeProductProviderRefStore as GeneratedFakeProductProviderRefStore, makeProductProviderRef } from './ProductProviderRef.generated';

/** The store the service uses: lookup by key and insert-ignore (the first insert of a key wins). */
export class FakeProductProviderRefStore extends GeneratedFakeProductProviderRefStore {
  /** Rows to put in the store right before the next insert, to play a request that got there first. */
  racedRows: ProductProviderRef[] = [];
  inserts = 0;

  async findByKey(providerId: number, productId: number): Promise<ProductProviderRef | null> {
    const key = ProductProviderRef.keyFor(providerId, productId);
    return this.productProviderRefs.find((row) => row.refKey === key) ?? null;
  }

  async insertIgnore(row: { productId: number; providerId: number; refKey: string; productReference: string; ownerId: number }): Promise<void> {
    this.inserts += 1;
    this.productProviderRefs.push(...this.racedRows);
    this.racedRows = [];
    if (this.productProviderRefs.some((existing) => existing.refKey === row.refKey)) return;
    this.productProviderRefs.push(makeProductProviderRef({ id: this.productProviderRefs.length + 1, ...row }));
  }
}
