import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { IntegrationStore } from '../../infrastructure/stores/IntegrationStore';
import { Integration } from '../../domain/models/Integration';
import { IntegrationType } from '../../domain/valueObjects/IntegrationType';
import type { IntegrationKind } from '../../domain/valueObjects/IntegrationKind';
import { parseIntegrationSettings } from '../../domain/valueObjects/settings/parseIntegrationSettings';
import { SecretBox } from '../../../../shared/crypto/SecretBox';
import { asBadRequest, requireText } from '../../../../shared/errors/domainErrors';

export interface CreateIntegrationDto {
  name: string;
  type: string;
  settings: string;
  ownerId: number;
}

export interface UpdateIntegrationDto {
  name?: string;
  settings?: string;
}

/** `apiKey` never round-trips through the generated DTO — it's sealed, never stored raw. */
export interface CreateIntegrationInput extends CreateIntegrationDto {
  apiKey: string;
}

/** A blank/omitted `apiKey` on update means "keep the current key". */
export interface UpdateIntegrationInput extends UpdateIntegrationDto {
  apiKey?: string;
}

@Injectable()
export class IntegrationService {
  private static readonly PAGE_SIZE = 10;
  private static readonly SEARCH_LIMIT = 20;

  constructor(
    private readonly integrationStore: IntegrationStore,
    private readonly secretBox: SecretBox,
  ) {}

  async listAll(ownerId?: number): Promise<Integration[]> {
    return this.integrationStore.findAll(ownerId);
  }

  async listPaginated(page: number, ownerId?: number): Promise<{
    items: Integration[];
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  }> {
    const pageNum = Math.max(1, Math.trunc(page) || 1);
    const { rows, total } = await this.integrationStore.findPaginated(
      (pageNum - 1) * IntegrationService.PAGE_SIZE,
      IntegrationService.PAGE_SIZE,
      ownerId,
    );
    return {
      items: rows,
      page: pageNum,
      pageSize: IntegrationService.PAGE_SIZE,
      total,
      totalPages: Math.max(1, Math.ceil(total / IntegrationService.PAGE_SIZE)),
    };
  }

  async search(query: string, ownerId?: number): Promise<Integration[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    return this.integrationStore.searchByName(trimmed, IntegrationService.SEARCH_LIMIT, ownerId);
  }

  async findById(id: number, ownerId?: number): Promise<Integration> {
    const integration = await this.integrationStore.findById(id, ownerId);
    if (!integration) throw new NotFoundException(`Integration #${id} not found`);
    return integration;
  }

  /** `ownerId`'s integration of `kind`, or `null` — an owner may have at most one per kind. */
  async findByKind(kind: IntegrationKind, ownerId: number): Promise<Integration | null> {
    const all = await this.integrationStore.findAll(ownerId);
    return all.find((integration) => integration.type.kind() === kind) ?? null;
  }

  async create(input: CreateIntegrationInput): Promise<Integration> {
    const type = asBadRequest(() => IntegrationType.create(input.type));
    asBadRequest(() => parseIntegrationSettings(type, input.settings));
    const apiKey = requireText(input.apiKey, 'API key');

    const existing = await this.findByKind(type.kind(), input.ownerId);
    if (existing) {
      const label = type.kind() === 'llm' ? 'an LLM' : 'an email';
      throw new BadRequestException(
        `You already have ${label} provider connected ("${existing.name}") — edit or delete it before connecting another.`,
      );
    }

    return this.integrationStore.create({
      name: input.name,
      type: type.toString(),
      settings: input.settings,
      secret: this.secretBox.seal(apiKey),
      secretHint: this.secretBox.hint(apiKey),
      ownerId: input.ownerId,
    });
  }

  async update(id: number, input: UpdateIntegrationInput, ownerId?: number): Promise<Integration> {
    const existing = await this.findById(id, ownerId);
    if (input.settings !== undefined) {
      asBadRequest(() => parseIntegrationSettings(existing.type, input.settings!));
    }

    const patch: Partial<{ name: string; settings: string; secret: string; secretHint: string }> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.settings !== undefined) patch.settings = input.settings;
    const newApiKey = input.apiKey?.trim();
    if (newApiKey) {
      patch.secret = this.secretBox.seal(newApiKey);
      patch.secretHint = this.secretBox.hint(newApiKey);
    }

    const updated = existing.withUpdates(patch);
    const saved = await this.integrationStore.update(id, {
      name: updated.name,
      settings: updated.settings.toString(),
      secret: updated.secret,
      secretHint: updated.secretHint,
    }, ownerId);

    if (!saved) throw new NotFoundException(`Integration #${id} not found after update`);
    return saved;
  }

  async delete(id: number, ownerId?: number): Promise<void> {
    await this.findById(id, ownerId); // 404s if missing/not owned, before touching anything
    await this.integrationStore.softDelete(id, ownerId);
  }
}
