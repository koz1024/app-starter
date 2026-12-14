import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PriceStore } from '../../infrastructure/stores/PriceStore';
import { ProviderStore } from '../../infrastructure/stores/ProviderStore';
import { ProductStore } from '../../infrastructure/stores/ProductStore';
import { Price } from '../../domain/models/Price';

export interface CreatePriceDto {
  productId: number;
  providerId: number;
  oldPrice?: string | null;
  pricingType?: string;
  currentPrice: string;
  expiresAt?: Date | null;
  countdownSeconds?: number | null;
  regularPrice: string;
  currencyCode: string;
  currencySymbol: string;
  billingInterval?: string | null;
  billingIntervalCount?: number | null;
  trialDays?: number | null;
  ownerId: number;
}

export interface UpdatePriceDto {
  productId?: number;
  providerId?: number;
  oldPrice?: string | null;
  pricingType?: string;
  currentPrice?: string;
  expiresAt?: Date | null;
  countdownSeconds?: number | null;
  regularPrice?: string;
  currencyCode?: string;
  currencySymbol?: string;
  billingInterval?: string | null;
  billingIntervalCount?: number | null;
  trialDays?: number | null;
}

@Injectable()
export class PriceService {
  private static readonly PAGE_SIZE = 10;
  private static readonly SEARCH_LIMIT = 20;

  constructor(
    private readonly priceStore: PriceStore,
    private readonly providerStore: ProviderStore,
    private readonly productStore: ProductStore,
  ) {}

  async listAll(ownerId?: number): Promise<Price[]> {
    return this.priceStore.findAll(ownerId);
  }

  async listPaginated(page: number, ownerId?: number): Promise<{
    items: Price[];
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  }> {
    const pageNum = Math.max(1, Math.trunc(page) || 1);
    const { rows, total } = await this.priceStore.findPaginated(
      (pageNum - 1) * PriceService.PAGE_SIZE,
      PriceService.PAGE_SIZE,
      ownerId,
    );
    return {
      items: rows,
      page: pageNum,
      pageSize: PriceService.PAGE_SIZE,
      total,
      totalPages: Math.max(1, Math.ceil(total / PriceService.PAGE_SIZE)),
    };
  }

  async search(query: string, ownerId?: number): Promise<Price[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    return this.priceStore.searchByCurrencyCode(trimmed, PriceService.SEARCH_LIMIT, ownerId);
  }

  async findById(id: number, ownerId?: number): Promise<Price> {
    const price = await this.priceStore.findById(id, ownerId);
    if (!price) throw new NotFoundException(`Price #${id} not found`);
    return price;
  }

  /** The non-deleted prices of a product. */
  async listByProduct(productId: number): Promise<Price[]> {
    return this.priceStore.findByProductId(productId);
  }

  async findByIds(ids: number[], ownerId?: number): Promise<Price[]> {
    return this.priceStore.findByIds(ids, ownerId);
  }

  async create(dto: CreatePriceDto): Promise<Price> {
    await this.assertProviderOwned(dto.providerId, dto.ownerId);
    await this.assertProductOwned(dto.productId, dto.ownerId);
    this.assertValid(dto);
    return this.priceStore.create({
      productId: dto.productId,
      providerId: dto.providerId,
      oldPrice: dto.oldPrice ?? null,
      pricingType: dto.pricingType ?? 'REGULAR',
      currentPrice: dto.currentPrice,
      expiresAt: dto.expiresAt ?? null,
      countdownSeconds: dto.countdownSeconds ?? null,
      regularPrice: dto.regularPrice,
      currencyCode: dto.currencyCode,
      currencySymbol: dto.currencySymbol,
      billingInterval: dto.billingInterval ?? null,
      billingIntervalCount: dto.billingIntervalCount ?? null,
      trialDays: dto.trialDays ?? null,
      ownerId: dto.ownerId,
    });
  }

  async update(id: number, dto: UpdatePriceDto, ownerId?: number): Promise<Price> {
    const existing = await this.findById(id, ownerId);
    if (dto.providerId !== undefined) {
      await this.assertProviderOwned(dto.providerId, existing.ownerId);
    }
    if (dto.productId !== undefined) {
      await this.assertProductOwned(dto.productId, existing.ownerId);
    }

    let updated: Price;
    try {
      updated = existing.withUpdates(dto);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const saved = await this.priceStore.update(id, {
      productId: updated.productId,
      providerId: updated.providerId,
      oldPrice: updated.oldPrice ? updated.oldPrice.toString() : null,
      pricingType: updated.pricingType.toString(),
      currentPrice: updated.currentPrice.toString(),
      expiresAt: updated.expiresAt,
      countdownSeconds: updated.countdownSeconds,
      regularPrice: updated.regularPrice.toString(),
      currencyCode: updated.currencyCode,
      currencySymbol: updated.currencySymbol,
      billingInterval: updated.billingInterval,
      billingIntervalCount: updated.billingIntervalCount,
      trialDays: updated.trialDays,
    }, ownerId);

    if (!saved) throw new NotFoundException(`Price #${id} not found after update`);
    return saved;
  }

  private async assertProviderOwned(providerId: number, priceOwnerId: number): Promise<void> {
    const provider = await this.providerStore.findById(providerId);
    if (!provider || provider.ownerId !== priceOwnerId) {
      throw new NotFoundException(`Provider #${providerId} not found`);
    }
  }

  /** The product must exist and belong to the price's owner; otherwise it is a bad reference (400). */
  private async assertProductOwned(productId: number, priceOwnerId: number): Promise<void> {
    const product = await this.productStore.findById(productId, priceOwnerId);
    if (!product) throw new BadRequestException(`Product #${productId} not found`);
  }

  private assertValid(dto: CreatePriceDto): void {
    try {
      new Price({
        id: 0,
        productId: dto.productId,
        providerId: dto.providerId,
        oldPrice: dto.oldPrice ?? null,
        pricingType: dto.pricingType ?? 'REGULAR',
        currentPrice: dto.currentPrice,
        expiresAt: dto.expiresAt ?? null,
        countdownSeconds: dto.countdownSeconds ?? null,
        regularPrice: dto.regularPrice,
        currencyCode: dto.currencyCode,
        currencySymbol: dto.currencySymbol,
        billingInterval: dto.billingInterval ?? null,
        billingIntervalCount: dto.billingIntervalCount ?? null,
        trialDays: dto.trialDays ?? null,
        ownerId: dto.ownerId,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }
}
