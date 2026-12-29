/**
 * 기능 3 · 쇼핑 주문내역·장바구니 연동 (07 → 08 → 09 → 01)
 * - 캡처 이미지는 메모리 버퍼로만 파싱하고 즉시 파기, 공유 텍스트 원문도 저장하지 않는다.
 *   DB에는 파싱 결과와 `original_destroyed_at` 만 남긴다.
 * - 09 구매 후 추천 수치는 `getShoppingSummary`(selectFood helpers.js 와 동일)로 실시간 계산한다.
 *     초기 상태 기준: before 5 → after 7 (+2), 새로 가능 = 파개장(고사리) · 김치찌개(참치캔),
 *     하나만 더 사면 = 버섯 크림파스타(부족: 파스타면)
 * - commit 은 "구매했어요 · 내 냉장고에 추가": 기존 재료는 수량 합산, 없으면 신규 추가.
 */

import { todayKst } from '../lib/date.js';
import { conflict, notFound, unprocessable } from '../lib/errors.js';
import { getShoppingSummary, withParticle, type CartLine } from '../lib/recipe-engine.js';
import { toCartImportDto } from '../lib/serializers.js';
import { RECIPES_SEED } from '../repositories/data/seed.js';
import type { CartImportEntity, CartImportItemEntity, Repositories } from '../repositories/repository.js';
import type { CartParserAdapter } from './cart-parser/cart-parser-adapter.js';
import { roundAmount, toFridgeEntry, type IngredientService } from './ingredient-service.js';

export interface UpdateCartImportItemInput {
  mapped_name?: string | null;
  is_food_ingredient?: boolean;
  add_amount?: number;
  add_unit?: string | null;
}

function isCountedFood(item: CartImportItemEntity): boolean {
  return (
    item.status === 'ACTIVE' &&
    item.isFoodIngredient &&
    (item.mappedName ?? '').trim() !== '' &&
    item.addAmount > 0 &&
    Boolean(item.addUnit)
  );
}

export class CartImportService {
  constructor(
    private readonly repos: Repositories,
    private readonly parser: CartParserAdapter,
    private readonly ingredients: IngredientService,
  ) {}

  private async requireImport(userId: string, importId: string) {
    const found = await this.repos.cartImports.findById(userId, importId);
    if (!found) {
      throw notFound('CART_IMPORT_NOT_FOUND', '장바구니 분석 결과를 찾을 수 없습니다.', {
        import_id: importId,
      });
    }
    return found;
  }

  private assertEditable(cartImport: CartImportEntity): void {
    if (cartImport.status === 'COMMITTED') {
      throw conflict('CART_IMPORT_ALREADY_COMMITTED', '이미 내 냉장고에 추가한 장바구니입니다.', {
        import_id: cartImport.id,
        committed_at: cartImport.committedAt,
      });
    }
  }

  /** 캡처 업로드 분석 */
  async createFromImage(
    userId: string,
    input: { image: { buffer: Buffer; mimeType: string }; mall: string | null },
  ) {
    let parsed;
    try {
      parsed = await this.parser.analyzeImage(input.image);
    } finally {
      // 원본 캡처 이미지 즉시 파기
      input.image.buffer.fill(0);
    }
    return this.persist(userId, 'capture', input.mall, parsed);
  }

  /** 공유 상품 텍스트 분석 */
  async createFromText(userId: string, input: { sharedText: string; mall: string | null }) {
    // 파싱 결과만 저장하고 원문 텍스트는 보관하지 않는다.
    const parsed = await this.parser.analyzeText(input.sharedText);
    return this.persist(userId, 'share_text', input.mall, parsed);
  }

  private async persist(
    userId: string,
    source: 'capture' | 'share_text',
    mall: string | null,
    parsed: Array<{
      productName: string;
      mappedName: string | null;
      isFoodIngredient: boolean;
      addAmount: number;
      addUnit: string | null;
    }>,
  ) {
    if (parsed.length === 0) {
      throw unprocessable('EMPTY_CART', '분석된 상품이 없습니다.', null);
    }
    const originalDestroyedAt = new Date().toISOString();
    const created = await this.repos.cartImports.create({
      userId,
      source,
      mall,
      originalDestroyedAt,
      items: parsed.map((item) => ({
        productName: item.productName,
        mappedName: item.mappedName,
        isFoodIngredient: item.isFoodIngredient,
        addAmount: roundAmount(item.addAmount),
        addUnit: item.addUnit,
      })),
    });
    return { data: toCartImportDto(created.cartImport, created.items) };
  }

  async get(userId: string, importId: string) {
    const found = await this.requireImport(userId, importId);
    return { data: toCartImportDto(found.cartImport, found.items) };
  }

  /** 매핑 재료명 수정 또는 식재료 제외(is_food_ingredient: false) */
  async updateItem(
    userId: string,
    importId: string,
    itemId: string,
    patch: UpdateCartImportItemInput,
  ) {
    const found = await this.requireImport(userId, importId);
    this.assertEditable(found.cartImport);

    const item = found.items.find((candidate) => candidate.id === itemId);
    if (!item) {
      throw notFound('CART_IMPORT_ITEM_NOT_FOUND', '장바구니 상품 항목을 찾을 수 없습니다.', {
        import_id: importId,
        item_id: itemId,
      });
    }

    const mappedName =
      patch.mapped_name !== undefined
        ? patch.mapped_name === null
          ? null
          : patch.mapped_name.trim() || null
        : item.mappedName;
    const isFood = patch.is_food_ingredient ?? item.isFoodIngredient;
    const addAmount = patch.add_amount !== undefined ? roundAmount(patch.add_amount) : item.addAmount;
    const addUnit = patch.add_unit !== undefined ? patch.add_unit : item.addUnit;

    if (isFood) {
      if (!mappedName) {
        throw unprocessable('MAPPED_NAME_REQUIRED', '식재료 이름을 입력해 주세요.', {
          import_id: importId,
          item_id: itemId,
        });
      }
      if (!(addAmount > 0) || !addUnit) {
        throw unprocessable(
          'ADD_AMOUNT_REQUIRED',
          '식재료로 추가하려면 수량과 단위가 필요합니다. (add_amount, add_unit)',
          { import_id: importId, item_id: itemId },
        );
      }
    }

    const updated = await this.repos.cartImports.updateItem(userId, importId, itemId, {
      mappedName,
      isFoodIngredient: isFood,
      addAmount,
      addUnit,
    });
    return { data: toCartImportDto(updated.cartImport, updated.items) };
  }

  /** 09 구매 후 추천 — 현재 냉장고 기준으로 실시간 계산 */
  async recommendations(userId: string, importId: string, today: string = todayKst()) {
    const found = await this.requireImport(userId, importId);
    const fridge = (await this.repos.ingredients.listByUser(userId))
      .filter((entity) => entity.status === 'ACTIVE')
      .map(toFridgeEntry);
    const cartLines: CartLine[] = found.items.filter(isCountedFood).map((item) => ({
      id: item.id,
      mappedName: item.mappedName,
      isFoodIngredient: item.isFoodIngredient,
      addAmount: item.addAmount,
      addUnit: item.addUnit,
    }));

    const summary = getShoppingSummary(RECIPES_SEED, fridge, cartLines, today);

    return {
      data: {
        import_id: found.cartImport.id,
        before_ready_count: summary.possibleBefore,
        after_ready_count: summary.possibleAfter,
        delta_count: summary.diff,
        before_almost_count: summary.almostBefore,
        after_almost_count: summary.almostAfter,
        food_ingredient_count: cartLines.length,
        newly_cookable: summary.unlocked.map(({ recipe, suppliedBy }) => ({
          recipe_id: recipe.id,
          name: recipe.name,
          time_minutes: recipe.time,
          difficulty: recipe.difficulty,
          servings: recipe.servings,
          supplied_by: suppliedBy,
          message: `장바구니의 ${withParticle(suppliedBy, '로')} 완성`,
        })),
        one_more_needed: summary.almostOneAway.map(({ recipe, missingName }) => ({
          recipe_id: recipe.id,
          name: recipe.name,
          time_minutes: recipe.time,
          difficulty: recipe.difficulty,
          servings: recipe.servings,
          missing_name: missingName,
          message: `부족: ${missingName}`,
        })),
        committed: found.cartImport.status === 'COMMITTED',
      },
    };
  }

  /** "구매했어요 · 내 냉장고에 추가" — 기존 재료 수량 합산, 신규 추가 */
  async commit(userId: string, importId: string, today: string = todayKst()) {
    const found = await this.requireImport(userId, importId);
    this.assertEditable(found.cartImport);

    const foodItems = found.items.filter(isCountedFood);
    if (foodItems.length === 0) {
      throw unprocessable(
        'NO_FOOD_INGREDIENTS',
        '추가할 식재료가 없어요. 상품을 재료로 바꿔 주세요.',
        { import_id: importId },
      );
    }

    const added: Array<{ ingredient_id: string; name: string; amount: number; unit: string }> = [];
    const updated: Array<{
      ingredient_id: string;
      name: string;
      previous_amount: number;
      added_amount: number;
      amount: number;
      unit: string;
    }> = [];

    for (const item of foodItems) {
      const name = item.mappedName!.trim();
      const existing = await this.repos.ingredients.findActiveByName(userId, name);
      if (existing) {
        // selectFood mergeCartIntoFridge 와 동일: 기존 단위는 그대로 두고 수량만 합산
        const next = await this.repos.ingredients.update(userId, existing.id, {
          amount: roundAmount(existing.amount + item.addAmount),
        });
        updated.push({
          ingredient_id: next.id,
          name: next.name,
          previous_amount: existing.amount,
          added_amount: item.addAmount,
          amount: next.amount,
          unit: next.unit,
        });
      } else {
        const created = await this.repos.ingredients.create({
          userId,
          name,
          amount: roundAmount(item.addAmount),
          unit: item.addUnit!,
          expiresOn: null,
        });
        added.push({
          ingredient_id: created.id,
          name: created.name,
          amount: created.amount,
          unit: created.unit,
        });
      }
    }

    const committedAt = new Date().toISOString();
    const committed = await this.repos.cartImports.markCommitted(userId, importId, committedAt);
    const summary = await this.ingredients.computeSummary(userId, today);

    return {
      data: {
        import_id: committed.cartImport.id,
        status: committed.cartImport.status,
        committed_at: committed.cartImport.committedAt,
        purchased_item_count: foodItems.length,
        added_count: added.length,
        updated_count: updated.length,
        merged_count: added.length + updated.length,
        added_ingredients: added,
        updated_ingredients: updated,
        summary,
        recipe_counts: summary.recipe_counts,
      },
    };
  }
}
