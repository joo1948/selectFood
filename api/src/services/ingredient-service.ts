/**
 * 기능 1 · 내 냉장고 재료 (01 내 냉장고)
 * - 목록은 커서 페이지네이션(기본 20 · 최대 50)이며 정렬은
 *   "유통기한 임박 먼저(오름차순) → created_at → id" 로 프론트의 splitFridge 와 같다.
 * - 유통기한 임박 판정: d_day <= 3 (selectFood helpers.js EXPIRING_DAYS).
 */

import type { AppConfig } from '../config.js';
import {
  decodeIngredientCursor,
  encodeIngredientCursor,
} from '../lib/cursor.js';
import { todayKst } from '../lib/date.js';
import { conflict, notFound } from '../lib/errors.js';
import {
  evaluateRecipe,
  isExpiring,
  type FridgeEntry,
  type Recipe,
} from '../lib/recipe-engine.js';
import { toIngredientDto } from '../lib/serializers.js';
import { RECIPES_SEED } from '../repositories/data/seed.js';
import type { IngredientEntity, Repositories, UpdateIngredientPatch } from '../repositories/repository.js';

export interface RecipeCounts {
  ready: number;
  almost: number;
}

export interface FridgeSummary {
  total_count: number;
  expiring_soon_count: number;
  cookable_recipe_count: number;
  recipe_counts: RecipeCounts;
}

export function roundAmount(value: number): number {
  return Math.round(value * 100) / 100;
}

export function toFridgeEntry(entity: IngredientEntity): FridgeEntry {
  return {
    id: entity.id,
    name: entity.name,
    amount: entity.amount,
    unit: entity.unit,
    expiresOn: entity.expiresOn,
    createdAt: entity.createdAt,
  };
}

export function computeRecipeCounts(
  fridge: FridgeEntry[],
  today: string,
  recipes: Recipe[] = RECIPES_SEED,
): RecipeCounts {
  let ready = 0;
  let almost = 0;
  for (const recipe of recipes) {
    const evaluation = evaluateRecipe(recipe, fridge, today);
    if (evaluation.status === 'possible') ready += 1;
    else if (evaluation.status === 'almost') almost += 1;
  }
  return { ready, almost };
}

interface IngredientSortKey {
  expiresOn: string | null;
  createdAt: string;
  id: string;
}

/** ingredients 정렬 비교자: expires_on ASC NULLS LAST, created_at ASC, id ASC */
export function compareIngredientKeys(a: IngredientSortKey, b: IngredientSortKey): number {
  const aNull = a.expiresOn === null;
  const bNull = b.expiresOn === null;
  if (aNull !== bNull) return aNull ? 1 : -1;
  if (a.expiresOn !== null && b.expiresOn !== null && a.expiresOn !== b.expiresOn) {
    return a.expiresOn < b.expiresOn ? -1 : 1;
  }
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return 0;
}

export interface ListIngredientsQuery {
  cursor?: string;
  limit: number;
  expiringSoon: boolean;
}

export interface CreateIngredientInput {
  name: string;
  amount: number;
  unit: string;
  expires_on: string | null;
}

export interface UpdateIngredientInput {
  name?: string;
  amount?: number;
  unit?: string;
  expires_on?: string | null;
}

export class IngredientService {
  constructor(
    private readonly repos: Repositories,
    private readonly config: AppConfig,
  ) {}

  private async activeEntities(userId: string): Promise<IngredientEntity[]> {
    const all = await this.repos.ingredients.listByUser(userId);
    return all.filter((entity) => entity.status === 'ACTIVE');
  }

  /** 01 화면 요약: 재료 수 · 유통기한 임박 수 · 지금 만들 수 있는 요리 수 */
  async computeSummary(userId: string, today: string = todayKst()): Promise<FridgeSummary> {
    const active = await this.activeEntities(userId);
    const entries = active.map(toFridgeEntry);
    const recipeCounts = computeRecipeCounts(entries, today);
    return {
      total_count: active.length,
      expiring_soon_count: active.filter((entity) => isExpiring({ expiresOn: entity.expiresOn }, today))
        .length,
      cookable_recipe_count: recipeCounts.ready,
      recipe_counts: recipeCounts,
    };
  }

  async list(userId: string, query: ListIngredientsQuery, today: string = todayKst()) {
    const active = (await this.activeEntities(userId)).sort(compareIngredientKeys);
    let candidates = query.expiringSoon
      ? active.filter((entity) => isExpiring({ expiresOn: entity.expiresOn }, today))
      : active;

    if (query.cursor) {
      const cursor = decodeIngredientCursor(query.cursor);
      candidates = candidates.filter(
        (entity) =>
          compareIngredientKeys(entity, {
            expiresOn: cursor.e,
            createdAt: cursor.c,
            id: cursor.i,
          }) > 0,
      );
    }

    const page = candidates.slice(0, query.limit);
    const last = page[page.length - 1];
    const hasMore = candidates.length > query.limit;
    const nextCursor =
      hasMore && last
        ? encodeIngredientCursor({ e: last.expiresOn, c: last.createdAt, i: last.id })
        : null;

    return {
      data: page.map((entity) => toIngredientDto(entity, today)),
      next_cursor: nextCursor,
      summary: await this.computeSummary(userId, today),
    };
  }

  async create(userId: string, input: CreateIngredientInput, today: string = todayKst()) {
    const existing = await this.repos.ingredients.findActiveByName(userId, input.name);
    if (existing) {
      throw conflict(
        'INGREDIENT_ALREADY_EXISTS',
        '같은 이름의 재료가 이미 냉장고에 있습니다. 수정(PATCH)으로 수량을 바꿔 주세요.',
        { existing_id: existing.id, name: existing.name },
      );
    }
    const created = await this.repos.ingredients.create({
      userId,
      name: input.name,
      amount: roundAmount(input.amount),
      unit: input.unit,
      expiresOn: input.expires_on,
    });
    return {
      data: toIngredientDto(created, today),
      summary: await this.computeSummary(userId, today),
    };
  }

  async update(
    userId: string,
    id: string,
    patch: UpdateIngredientInput,
    today: string = todayKst(),
  ) {
    const entity = await this.repos.ingredients.findById(userId, id);
    if (!entity || entity.status === 'DELETED') {
      throw notFound('INGREDIENT_NOT_FOUND', '재료를 찾을 수 없습니다.', { id });
    }

    if (patch.name !== undefined && patch.name !== entity.name) {
      const clash = await this.repos.ingredients.findActiveByName(userId, patch.name);
      if (clash && clash.id !== id) {
        throw conflict(
          'INGREDIENT_ALREADY_EXISTS',
          '같은 이름의 재료가 이미 냉장고에 있습니다.',
          { existing_id: clash.id, name: clash.name },
        );
      }
    }

    const updatePatch: UpdateIngredientPatch = {};
    if (patch.name !== undefined) updatePatch.name = patch.name;
    if (patch.amount !== undefined) updatePatch.amount = roundAmount(patch.amount);
    if (patch.unit !== undefined) updatePatch.unit = patch.unit;
    if (patch.expires_on !== undefined) updatePatch.expiresOn = patch.expires_on;

    const updated = await this.repos.ingredients.update(userId, id, updatePatch);
    return {
      data: toIngredientDto(updated, today),
      summary: await this.computeSummary(userId, today),
    };
  }

  /** 소프트 삭제: status='DELETED', deleted_at 기록 (행은 남긴다) */
  async remove(userId: string, id: string, today: string = todayKst()) {
    const entity = await this.repos.ingredients.findById(userId, id);
    if (!entity || entity.status === 'DELETED') {
      throw notFound('INGREDIENT_NOT_FOUND', '재료를 찾을 수 없습니다.', { id });
    }
    const deleted = await this.repos.ingredients.update(userId, id, {
      status: 'DELETED',
      deletedAt: new Date().toISOString(),
    });
    return {
      data: toIngredientDto(deleted, today),
      summary: await this.computeSummary(userId, today),
    };
  }
}
