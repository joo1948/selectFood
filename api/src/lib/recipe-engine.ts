/**
 * 요리 추천·차감·장바구니 합산 계산 엔진
 * - `work/selectFood/src/lib/helpers.js` 의 규칙을 서버용 TypeScript로 그대로 옮긴 것이다.
 * - 규칙을 바꿀 때는 프론트엔드(selectFood)와 반드시 함께 맞춘다. (README "정합성 메모" 참고)
 */

import { diffDays } from './date.js';
import { AppError } from './errors.js';

/** D-day가 이 값 이하이면 "유통기한 임박"으로 본다. */
export const EXPIRING_DAYS = 3;

/** 개수로 세는 단위 — 요리할 때 최소 0.5개 이상을 차감한다. */
export const COUNT_UNITS = [
  '개',
  '모',
  '단',
  '통',
  '팩',
  '봉',
  '입',
  '대',
  '포기',
  '큰술',
] as const;

/** API에서 허용하는 단위 전체 (개수 단위 + 중량/부피 단위) */
export const SUPPORTED_UNITS = [...COUNT_UNITS, 'g', 'ml'] as const;

export type SupportedUnit = (typeof SUPPORTED_UNITS)[number];

export interface RecipeIngredient {
  name: string;
  amount?: number | null;
  unit?: string | null;
  optional?: boolean;
}

export interface Recipe {
  id: string;
  name: string;
  /** 조리 시간(분) */
  time: number;
  difficulty: string;
  servings: number;
  cuisine: string;
  diet: boolean;
  ingredients: RecipeIngredient[];
  steps: string[];
}

/** 냉장고에 있는 재료의 최소 표현 (레시피 계산 전용) */
export interface FridgeEntry {
  id: string;
  name: string;
  amount: number;
  unit: string;
  /** 유통기한 `YYYY-MM-DD`, 없으면 null */
  expiresOn: string | null;
  /** 정렬용 생성 시각 (ISO-8601 UTC) */
  createdAt: string;
}

export interface RecipeFilterDef {
  id: string;
  label: string;
  /** API `?tags=` 에서 쓰는 값 (라벨의 공백을 `_` 로 바꾼 형태) */
  tag: string;
  test: (recipe: Recipe) => boolean;
}

export const FILTER_DEFS: RecipeFilterDef[] = [
  { id: 'time15', label: '15분 이내', tag: '15분_이내', test: (recipe) => recipe.time <= 15 },
  { id: 'one', label: '1인분', tag: '1인분', test: (recipe) => recipe.servings === 1 },
  { id: 'korean', label: '한식', tag: '한식', test: (recipe) => recipe.cuisine === '한식' },
  { id: 'diet', label: '다이어트', tag: '다이어트', test: (recipe) => recipe.diet === true },
];

/** 유통기한까지 남은 일수 (D-day). 유통기한이 없으면 null. */
export function dDayOf(entry: Pick<FridgeEntry, 'expiresOn'>, today: string): number | null {
  if (!entry.expiresOn) return null;
  return diffDays(today, entry.expiresOn);
}

export function isExpiring(entry: Pick<FridgeEntry, 'expiresOn'>, today: string): boolean {
  const dDay = dDayOf(entry, today);
  return dDay !== null && dDay <= EXPIRING_DAYS;
}

/**
 * 냉장고에 있는 재료가 요리에 필요한 양을 채우는지 확인한다.
 * - 같은 단위: 보유 수량 >= 필요 수량
 * - 다른 단위(예: 대파 1단 vs 1/2대, 우유 1팩 vs 200ml): 한 포장 단위가 있으면 충분한 것으로 본다.
 */
export function hasEnough(
  owned: Pick<FridgeEntry, 'amount' | 'unit'> | null | undefined,
  need: RecipeIngredient,
): boolean {
  if (!owned) return false;
  if (need.amount == null) return true;
  if (owned.unit === need.unit) return owned.amount + 1e-9 >= need.amount;
  return owned.amount > 0;
}

export interface EvaluatedIngredient {
  ing: RecipeIngredient;
  owned: boolean;
  ownedItem: FridgeEntry | undefined;
}

export interface RecipeEvaluation {
  possible: boolean;
  missing: RecipeIngredient[];
  missingCount: number;
  expiringIngredients: FridgeEntry[];
  status: 'possible' | 'almost' | 'far';
  ingredients: EvaluatedIngredient[];
}

/** 레시피 하나의 가능 여부·부족 재료·재료별 보유 현황을 계산한다. */
export function evaluateRecipe(recipe: Recipe, fridge: FridgeEntry[], today: string): RecipeEvaluation {
  const findItem = (name: string) => fridge.find((item) => item.name === name);

  const required = recipe.ingredients.filter((ing) => !ing.optional);
  const missing = required.filter((ing) => !hasEnough(findItem(ing.name), ing));
  const possible = missing.length === 0;

  const expiringIngredients: FridgeEntry[] = [];
  for (const ing of recipe.ingredients) {
    const item = findItem(ing.name);
    if (item && isExpiring(item, today) && !expiringIngredients.some((found) => found.id === item.id)) {
      expiringIngredients.push(item);
    }
  }

  return {
    possible,
    missing,
    missingCount: missing.length,
    expiringIngredients,
    status: possible ? 'possible' : missing.length <= 2 ? 'almost' : 'far',
    ingredients: recipe.ingredients.map((ing) => {
      const ownedItem = findItem(ing.name);
      return { ing, owned: hasEnough(ownedItem, ing), ownedItem };
    }),
  };
}

/** 레시피에 적용되는 필터 id 목록 (예: ['time15', 'one', 'korean', 'diet']) */
export function recipeTagIds(recipe: Recipe): string[] {
  return FILTER_DEFS.filter((filter) => filter.test(recipe)).map((filter) => filter.id);
}

/**
 * `?tags=` 값을 필터 id 로 바꾼다. 필터 id(`time15`)와 한국어 태그(`15분_이내`)를 모두 받는다.
 * 모르는 값이면 400 VALIDATION_ERROR.
 */
export function resolveTagIds(rawTags: string[]): string[] {
  const resolved: string[] = [];
  for (const raw of rawTags) {
    const trimmed = raw.trim();
    if (trimmed === '') continue;
    const found = FILTER_DEFS.find(
      (filter) => filter.id === trimmed || filter.tag === trimmed || filter.label === trimmed,
    );
    if (!found) {
      throw new AppError(400, 'VALIDATION_ERROR', '알 수 없는 tags 값이 포함되어 있습니다.', {
        issues: [
          {
            path: 'tags',
            message: `허용된 태그: ${FILTER_DEFS.map((filter) => filter.tag).join(', ')} (또는 id: ${FILTER_DEFS.map((filter) => filter.id).join(', ')})`,
            code: 'custom',
          },
        ],
        received: trimmed,
      });
    }
    if (!resolved.includes(found.id)) resolved.push(found.id);
  }
  return resolved;
}

/** 선택한 필터를 "모두" 만족하는 레시피만 통과시킨다. (selectFood matchesFilters 와 동일) */
export function matchesFilters(recipe: Recipe, activeFilterIds: string[]): boolean {
  if (activeFilterIds.length === 0) return true;
  return activeFilterIds.every((id) => {
    const filter = FILTER_DEFS.find((def) => def.id === id);
    return filter ? filter.test(recipe) : true;
  });
}

export interface CartLine {
  id: string;
  mappedName: string | null;
  isFoodIngredient: boolean;
  addAmount: number;
  addUnit: string | null;
}

/**
 * 장바구니 식재료를 냉장고에 합친 "구매 후" 냉장고를 만든다. (원본은 바꾸지 않음)
 * 같은 재료가 이미 있으면 수량을 더하고(단위는 기존 그대로), 없으면 새 항목으로 추가한다.
 */
export function mergeCartIntoFridgePreview(fridge: FridgeEntry[], cart: CartLine[]): FridgeEntry[] {
  const next = fridge.map((item) => ({ ...item }));

  for (const product of cart) {
    if (!product.isFoodIngredient) continue;
    const name = (product.mappedName ?? '').trim();
    if (!name) continue;

    const index = next.findIndex((item) => item.name === name);
    if (index >= 0) {
      const item = next[index]!;
      next[index] = {
        ...item,
        amount: Math.round((item.amount + product.addAmount) * 100) / 100,
      };
    } else {
      next.push({
        id: `cart-${product.id}`,
        name,
        amount: product.addAmount,
        unit: product.addUnit ?? '',
        expiresOn: null,
        createdAt: '',
      });
    }
  }

  return next;
}

export interface CookChange {
  id: string;
  name: string;
  previousAmount: number;
  decrement: number;
  remainingAmount: number;
  removed: boolean;
}

/**
 * "요리 완료 · 쓴 재료 빼기" — 요리에 쓴 재료를 냉장고에서 실제로 차감한다.
 * - 같은 단위: 필요 수량만큼 차감 (개수 단위는 최소 0.5)
 * - 다른 단위: 포장 하나(1단위) 차감
 * - 0 이하가 되면 냉장고에서 제거 (소프트 삭제)
 */
export function cookRecipePlan(
  recipe: Recipe,
  fridge: FridgeEntry[],
): { next: FridgeEntry[]; changes: CookChange[] } {
  const next = fridge.map((item) => ({ ...item }));
  const changes: CookChange[] = [];

  for (const ing of recipe.ingredients) {
    const index = next.findIndex((item) => item.name === ing.name);
    if (index < 0) continue;

    const item = next[index]!;
    let decrement: number;
    let remain: number;
    if (item.unit === ing.unit && ing.amount != null) {
      decrement = (COUNT_UNITS as readonly string[]).includes(item.unit)
        ? Math.max(ing.amount, 0.5)
        : ing.amount;
      remain = item.amount - decrement;
    } else {
      decrement = 1;
      remain = item.amount - 1;
    }
    remain = Math.round(remain * 100) / 100;

    if (remain <= 0.01) {
      next.splice(index, 1);
      changes.push({
        id: item.id,
        name: item.name,
        previousAmount: item.amount,
        decrement,
        remainingAmount: 0,
        removed: true,
      });
    } else {
      next[index] = { ...item, amount: remain };
      changes.push({
        id: item.id,
        name: item.name,
        previousAmount: item.amount,
        decrement,
        remainingAmount: remain,
        removed: false,
      });
    }
  }

  return { next, changes };
}

export interface ShoppingSummary {
  fridgeWithCart: FridgeEntry[];
  unlocked: Array<{ recipe: Recipe; suppliedBy: string }>;
  almostOneAway: Array<{ recipe: Recipe; missingName: string }>;
  possibleBefore: number;
  possibleAfter: number;
  almostBefore: number;
  almostAfter: number;
  diff: number;
}

/**
 * 장바구니 분석 요약 (09 구매 후 추천)
 * - before/after: 장바구니를 사기 전/후에 만들 수 있는 요리 수
 * - unlocked: 장바구니 덕분에 새로 만들 수 있게 되는 요리와, 그 결정적 재료
 * - almostOneAway: 장바구니 덕분에 "한 가지만 더 사면" 되는 요리
 */
export function getShoppingSummary(
  recipes: Recipe[],
  fridge: FridgeEntry[],
  cart: CartLine[],
  today: string,
): ShoppingSummary {
  const fridgeWithCart = mergeCartIntoFridgePreview(fridge, cart);
  const before = recipes.map((recipe) => ({ recipe, ev: evaluateRecipe(recipe, fridge, today) }));
  const after = recipes.map((recipe) => ({
    recipe,
    ev: evaluateRecipe(recipe, fridgeWithCart, today),
  }));

  const possibleBefore = before.filter((entry) => entry.ev.possible).length;
  const possibleAfter = after.filter((entry) => entry.ev.possible).length;
  const almostBefore = before.filter((entry) => entry.ev.status === 'almost').length;
  const almostAfter = after.filter((entry) => entry.ev.status === 'almost').length;

  const unlocked: Array<{ recipe: Recipe; suppliedBy: string }> = [];
  const almostOneAway: Array<{ recipe: Recipe; missingName: string }> = [];

  after.forEach((entry, index) => {
    const prev = before[index]!;

    if (entry.ev.possible && !prev.ev.possible) {
      const prevMissingNames = prev.ev.missing.map((missing) => missing.name);
      const suppliedBy =
        prevMissingNames.find((name) =>
          cart.some((product) => product.isFoodIngredient && (product.mappedName ?? '').trim() === name),
        ) ??
        prevMissingNames[0] ??
        '';
      unlocked.push({ recipe: entry.recipe, suppliedBy });
    }

    if (
      !entry.ev.possible &&
      entry.ev.missingCount === 1 &&
      entry.ev.missingCount < prev.ev.missingCount
    ) {
      almostOneAway.push({ recipe: entry.recipe, missingName: entry.ev.missing[0]!.name });
    }
  });

  return {
    fridgeWithCart,
    unlocked,
    almostOneAway,
    possibleBefore,
    possibleAfter,
    almostBefore,
    almostAfter,
    diff: possibleAfter - possibleBefore,
  };
}

const FRACTIONS: Array<[number, string]> = [
  [0.125, '1/8'],
  [0.25, '1/4'],
  [0.3333, '1/3'],
  [0.5, '1/2'],
  [0.6667, '2/3'],
  [0.75, '3/4'],
];

/** 0.25 → "1/4", 150 → "150" 처럼 수량을 보기 좋게 바꾼다. */
export function formatAmount(amount: number | null | undefined): string {
  if (amount == null) return '';
  const fraction = FRACTIONS.find(([value]) => Math.abs(value - amount) < 0.02);
  if (fraction) return fraction[1];
  return String(Math.round(amount * 100) / 100);
}

export function formatQty(amount: number | null | undefined, unit = ''): string {
  if (amount == null) return '';
  return `${formatAmount(amount)}${unit}`;
}

/** 한국어 조사(을/를, 으로/로)를 받침에 맞춰 붙입니다. */
export function withParticle(word: string, kind: '을' | '로' = '을'): string {
  if (!word) return '';
  const code = word.charCodeAt(word.length - 1);
  const isHangul = code >= 0xac00 && code <= 0xd7a3;
  const batchim = isHangul ? (code - 0xac00) % 28 : 0;
  if (kind === '을') return word + (batchim ? '을' : '를');
  if (kind === '로') return word + (batchim && batchim !== 8 ? '으로' : '로');
  return word;
}
