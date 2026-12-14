import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ProviderStore } from '../../infrastructure/stores/ProviderStore';
import { Provider } from '../../domain/models/Provider';
import { ProviderCredentials, type ProviderKeys } from './ProviderCredentials';

export interface CreateProviderDto {
  name: string;
  type?: string;
  config: string;
  ownerId: number;
}

export interface UpdateProviderDto {
  name?: string;
  type?: string;
  config?: string;
}

// The keys are never DTO fields (they are sealed, never stored raw), so they ride outside the
// generated DTO blocks above, where a `generate` re-run can't drop them.
export type CreateProviderInput = CreateProviderDto & ProviderKeys;
export type UpdateProviderInput = UpdateProviderDto & ProviderKeys;

@Injectable()
export class ProviderService {
  private static readonly PAGE_SIZE = 10;
  private static readonly SEARCH_LIMIT = 20;

  constructor(
    private readonly providerStore: ProviderStore,
    private readonly credentials: ProviderCredentials,
  ) {}

  async listAll(ownerId?: number): Promise<Provider[]> {
    return this.providerStore.findAll(ownerId);
  }

  async listPaginated(page: number, ownerId?: number): Promise<{
    items: Provider[];
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  }> {
    const pageNum = Math.max(1, Math.trunc(page) || 1);
    const { rows, total } = await this.providerStore.findPaginated(
      (pageNum - 1) * ProviderService.PAGE_SIZE,
      ProviderService.PAGE_SIZE,
      ownerId,
    );
    return {
      items: rows,
      page: pageNum,
      pageSize: ProviderService.PAGE_SIZE,
      total,
      totalPages: Math.max(1, Math.ceil(total / ProviderService.PAGE_SIZE)),
    };
  }

  async search(query: string, ownerId?: number): Promise<Provider[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    return this.providerStore.searchByName(trimmed, ProviderService.SEARCH_LIMIT, ownerId);
  }

  async findById(id: number, ownerId?: number): Promise<Provider> {
    const provider = await this.providerStore.findById(id, ownerId);
    if (!provider) throw new NotFoundException(`Provider #${id} not found`);
    return provider;
  }

  async create(dto: CreateProviderInput): Promise<Provider> {
    this.credentials.assertNoKeysIn(dto.config);
    this.assertValid(dto);
    const { secret, secretHint } = this.credentials.seal({ secretKey: dto.secretKey, webhookSecret: dto.webhookSecret });
    return this.providerStore.create({
      name: dto.name,
      type: dto.type ?? 'Stripe',
      config: dto.config?.trim() ? dto.config : '{}',
      secret,
      secretHint,
      ownerId: dto.ownerId,
    });
  }

  async update(id: number, dto: UpdateProviderInput, ownerId?: number): Promise<Provider> {
    this.credentials.assertNoKeysIn(dto.config);
    const existing = await this.findById(id, ownerId);
    const { secretKey, webhookSecret, ...fields } = dto;
    // A key left blank or out keeps the stored one; a filled one replaces it.
    const keyChanges = Object.fromEntries(
      Object.entries({ secretKey, webhookSecret }).filter(([, v]) => typeof v === 'string' && v.trim() !== ''),
    ) as ProviderKeys;
    const sealed = Object.keys(keyChanges).length > 0
      ? this.credentials.seal({ ...this.credentials.open(existing.secret), ...keyChanges })
      : {};
    let updated: Provider;
    try {
      updated = existing.withUpdates({ ...fields, ...sealed });
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const saved = await this.providerStore.update(id, {
      name: updated.name,
      type: updated.type.toString(),
      config: updated.config.toString(),
      secret: updated.secret,
      secretHint: updated.secretHint,
    }, ownerId);

    if (!saved) throw new NotFoundException(`Provider #${id} not found after update`);
    return saved;
  }

  async delete(id: number, ownerId?: number): Promise<void> {
    await this.findById(id, ownerId);
    await this.providerStore.softDelete(id, ownerId);
  }

  private assertValid(dto: CreateProviderDto): void {
    try {
      new Provider({
        id: 0,
        name: dto.name,
        type: dto.type ?? 'Stripe',
        config: dto.config?.trim() ? dto.config : '{}',
        secret: '',
        secretHint: '',
        ownerId: dto.ownerId,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }
}
