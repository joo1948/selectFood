/**
 * 기능 2 · 만들 수 있는 요리 추천 & 레시피 상세 (04 · 05 → 06 → 01)
 * - 계산 규칙은 `work/selectFood/src/lib/helpers.js` 와 동일하다.
 * - counts 는 "현재 적용한 tags 필터" 기준의 바로 가능 / 거의 가능 개수이며, tab 과는 무관하다.
 *   (프론트 RecommendScreen 이 필터된 목록에서 possible / almost 를 세는 방식과 같다)
 */

import {
  decodeRecipeCursor,
  encodeRecipeCursor,
} from '../lib/cursor.js';
import { todayKst } from '../lib/date.js';
import { AppError, notFound, unprocessable } from '../lib/errors.js';
import {
  cookRecipePlan,
  dDayOf,
  evaluateRecipe,
  matchesFilters,
  recipeTagIds,
  type FridgeEntry,
  type Recipe,
  type RecipeEvaluation,
  type RecipeIngredient,
} from '../lib/recipe-engine.js';
import { RECIPES_SEED } from '../repositories/data/seed.js';
import type { Repositories } from '../repositories/repository.js';
import { roundAmount, toFridgeEntry, type IngredientService } from './ingredient-service.js';

export type RecipeTab = 'ready' | 'almost';

export interface ListRecipesQuery {
  tab: RecipeTab;
  tagIds: string[];
  cursor?: string;
  limit: number;
}

function missingDto(missing: RecipeIngredient[]) {
  return missing.map((ing) => ({
    name: ing.name,
    amount: ing.amount ?? null,
    unit: ing.unit ?? null,
  }));
}

export class RecipeService {
  constructor(
    private readonly repos: Repositories,
    private readonly ingredients: IngredientService,
  ) {}

  private async fridgeEntries(userId: string): Promise<FridgeEntry[]> {
    const all = await this.repos.ingredients.listByUser(userId);
    return all.filter((entity) => entity.status === 'ACTIVE').map(toFridgeEntry);
  }

  private toSummaryDto(recipe: Recipe, evaluation: RecipeEvaluation, today: string) {
    return {
      id: recipe.id,
      name: recipe.name,
      time_minutes: recipe.time,
      difficulty: recipe.difficulty,
      servings: recipe.servings,
      cuisine: recipe.cuisine,
      diet: recipe.diet,
      tags: recipeTagIds(recipe),
      status: evaluation.status,
      possible: evaluation.possible,
      missing_count: evaluation.missingCount,
      missing_ingredients: missingDto(evaluation.missing),
      expiring_ingredients_used: evaluation.expiringIngredients.map((item) => ({
        ingredient_id: item.id,
        name: item.name,
        d_day: dDayOf(item, today),
        expires_on: item.expiresOn,
        amount: item.amount,
        unit: item.unit,
      })),
    };
  }

  async list(userId: string, query: ListRecipesQuery, today: string = todayKst()) {
    const fridge = await this.fridgeEntries(userId);
    const evaluated = RECIPES_SEED.map((recipe) => ({
      recipe,
      evaluation: evaluateRecipe(recipe, fridge, today),
    }));

    const filtered = evaluated.filter(({ recipe }) => matchesFilters(recipe, query.tagIds));
    const counts = {
      ready: filtered.filter(({ evaluation }) => evaluation.status === 'possible').length,
      almost: filtered.filter(({ evaluation }) => evaluation.status === 'almost').length,
    };

    const tabList = filtered.filter(({ evaluation }) =>
      query.tab === 'ready' ? evaluation.status === 'possible' : evaluation.status === 'almost',
    );

    let start = 0;
    if (query.cursor) {
      const cursor = decodeRecipeCursor(query.cursor);
      const index = tabList.findIndex(({ recipe }) => recipe.id === cursor.a);
      if (index < 0) {
        throw new AppError(400, 'VALIDATION_ERROR', 'cursor 값이 올바르지 않습니다.', {
          issues: [
            {
              path: 'cursor',
              message: '이전 응답의 next_cursor 값을 그대로 사용하세요.',
              code: 'custom',
            },
          ],
        });
      }
      start = index + 1;
    }

    const page = tabList.slice(start, start + query.limit);
    const last = page[page.length - 1];
    const hasMore = start + query.limit < tabList.length;
    const nextCursor =
      hasMore && last ? encodeRecipeCursor({ a: last.recipe.id }) : null;

    return {
      data: page.map(({ recipe, evaluation }) => this.toSummaryDto(recipe, evaluation, today)),
      next_cursor: nextCursor,
      counts,
    };
  }

  async detail(userId: string, recipeId: string, today: string = todayKst()) {
    const recipe = RECIPES_SEED.find((candidate) => candidate.id === recipeId);
    if (!recipe) {
      throw notFound('RECIPE_NOT_FOUND', '레시피를 찾을 수 없습니다.', { recipe_id: recipeId });
    }
    const fridge = await this.fridgeEntries(userId);
    const evaluation = evaluateRecipe(recipe, fridge, today);
    return {
      data: {
        ...this.toSummaryDto(recipe, evaluation, today),
        ingredients: evaluation.ingredients.map(({ ing, owned, ownedItem }) => ({
          name: ing.name,
          amount: ing.amount ?? null,
          unit: ing.unit ?? null,
          optional: Boolean(ing.optional),
          // optional: 선택 재료 / in_stock: 보유 / missing: 부족
          status: ing.optional ? 'optional' : owned ? 'in_stock' : 'missing',
          owned,
          owned_ingredient_id: ownedItem?.id ?? null,
          owned_amount: ownedItem?.amount ?? null,
          owned_unit: ownedItem?.unit ?? null,
        })),
        steps: recipe.steps,
        // selectFood 시드 데이터에는 영양 정보가 없다 (향후 확장 포인트)
        nutrition: null,
      },
    };
  }

  /** "요리 완료 · 쓴 재료 빼기" — 가능한 요리만 완료할 수 있고, 재료를 실제 차감한다. */
  async complete(userId: string, recipeId: string, today: string = todayKst()) {
    const recipe = RECIPES_SEED.find((candidate) => candidate.id === recipeId);
    if (!recipe) {
      throw notFound('RECIPE_NOT_FOUND', '레시피를 찾을 수 없습니다.', { recipe_id: recipeId });
    }

    const activeEntities = (await this.repos.ingredients.listByUser(userId)).filter(
      (entity) => entity.status === 'ACTIVE',
    );
    const fridge = activeEntities.map(toFridgeEntry);
    const evaluation = evaluateRecipe(recipe, fridge, today);
    if (!evaluation.possible) {
      throw unprocessable('RECIPE_NOT_COOKABLE', '재료가 부족해 아직 이 요리를 완성할 수 없습니다.', {
        recipe_id: recipe.id,
        missing_ingredients: missingDto(evaluation.missing),
      });
    }

    const { changes } = cookRecipePlan(recipe, fridge);
    const unitById = new Map(activeEntities.map((entity) => [entity.id, entity.unit]));
    const completedAt = new Date().toISOString();

    for (const change of changes) {
      if (change.removed) {
        // 0 이하가 되면 소프트 삭제
        await this.repos.ingredients.update(userId, change.id, {
          status: 'DELETED',
          deletedAt: completedAt,
        });
      } else {
        await this.repos.ingredients.update(userId, change.id, {
          amount: change.remainingAmount,
        });
      }
    }

    await this.repos.completions.record({
      userId,
      recipeId: recipe.id,
      usedIngredients: changes.map((change) => ({
        name: change.name,
        amount: roundAmount(change.decrement),
        unit: unitById.get(change.id) ?? '',
      })),
    });

    const summary = await this.ingredients.computeSummary(userId, today);
    return {
      data: {
        recipe_id: recipe.id,
        recipe_name: recipe.name,
        completed_at: completedAt,
        used_ingredients: changes.map((change) => ({
          ingredient_id: change.id,
          name: change.name,
          previous_amount: change.previousAmount,
          amount_used: roundAmount(change.decrement),
          remaining_amount: change.remainingAmount,
          action: change.removed ? 'removed' : 'decreased',
        })),
        removed_ingredients: changes
          .filter((change) => change.removed)
          .map((change) => ({ ingredient_id: change.id, name: change.name, amount: change.previousAmount })),
        updated_ingredients: changes
          .filter((change) => !change.removed)
          .map((change) => ({
            ingredient_id: change.id,
            name: change.name,
            previous_amount: change.previousAmount,
            amount: change.remainingAmount,
          })),
        summary,
        recipe_counts: summary.recipe_counts,
      },
    };
  }
}
