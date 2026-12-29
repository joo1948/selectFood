import { RECIPES } from '../data/appData.js';

/** D-day가 이 값 이하이면 "유통기한 임박"으로 봅니다. */
export const EXPIRING_DAYS = 3;

/** 개수로 세는 단위 — 요리할 때 최소 0.5개 이상을 차감합니다. */
const COUNT_UNITS = ['개', '모', '단', '통', '팩', '봉', '입', '대', '포기', '큰술'];

const FRACTIONS = [
  [0.125, '1/8'],
  [0.25, '1/4'],
  [0.3333, '1/3'],
  [0.5, '1/2'],
  [0.6667, '2/3'],
  [0.75, '3/4'],
];

export const FILTERS = [
  { id: 'time15', label: '15분 이내', test: (recipe) => recipe.time <= 15 },
  { id: 'one', label: '1인분', test: (recipe) => recipe.servings === 1 },
  { id: 'korean', label: '한식', test: (recipe) => recipe.cuisine === '한식' },
  { id: 'diet', label: '다이어트', test: (recipe) => recipe.diet === true },
];

export function uid(prefix = 'id') {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

/** 0.25 → "1/4", 150 → "150" 처럼 수량을 보기 좋게 바꿉니다. */
export function formatAmount(amount) {
  if (amount == null) return '';
  const fraction = FRACTIONS.find(([value]) => Math.abs(value - amount) < 0.02);
  if (fraction) return fraction[1];
  return String(Math.round(amount * 100) / 100);
}

export function formatQty(amount, unit = '') {
  if (amount == null) return '';
  return `${formatAmount(amount)}${unit}`;
}

/** 한국어 조사(을/를, 으로/로)를 받침에 맞춰 붙입니다. */
export function withParticle(word, kind = '을') {
  if (!word) return '';
  const code = word.charCodeAt(word.length - 1);
  const isHangul = code >= 0xac00 && code <= 0xd7a3;
  const batchim = isHangul ? (code - 0xac00) % 28 : 0;
  if (kind === '을') return word + (batchim ? '을' : '를');
  if (kind === '로') return word + (batchim && batchim !== 8 ? '으로' : '로');
  return word;
}

export function isExpiring(item) {
  return item.dDay != null && item.dDay <= EXPIRING_DAYS;
}

/** 냉장고 재료를 "유통기한 임박" / "보관 중인 재료"로 나눕니다. (임박 순 정렬) */
export function splitFridge(fridge) {
  const expiring = fridge.filter(isExpiring).sort((a, b) => a.dDay - b.dDay);
  const stored = fridge.filter((item) => !isExpiring(item));
  return { expiring, stored };
}

/**
 * 냉장고에 있는 재료가 요리에 필요한 양을 채우는지 확인합니다.
 * - 같은 단위: 보유 수량 >= 필요 수량
 * - 다른 단위(예: 대파 1단 vs 1/2대, 우유 1팩 vs 200ml): 한 포장 단위가 있으면 충분한 것으로 봅니다.
 */
export function hasEnough(owned, need) {
  if (!owned) return false;
  if (need.amount == null) return true;
  if (owned.unit === need.unit) return owned.amount + 1e-9 >= need.amount;
  return owned.amount > 0;
}

/** 레시피 하나의 가능 여부·부족 재료·재료별 보유 현황을 계산합니다. */
export function evaluateRecipe(recipe, fridge) {
  const findItem = (name) => fridge.find((item) => item.name === name);

  const required = recipe.ingredients.filter((ing) => !ing.optional);
  const missing = required.filter((ing) => !hasEnough(findItem(ing.name), ing));
  const possible = missing.length === 0;

  const expiringIngredient = recipe.ingredients
    .map((ing) => findItem(ing.name))
    .filter(Boolean)
    .find((item) => isExpiring(item));

  return {
    possible,
    missing,
    missingCount: missing.length,
    expiringIngredient,
    status: possible ? 'possible' : missing.length <= 2 ? 'almost' : 'far',
    ingredients: recipe.ingredients.map((ing) => {
      const ownedItem = findItem(ing.name);
      return { ...ing, owned: hasEnough(ownedItem, ing), ownedItem };
    }),
  };
}

export function matchesFilters(recipe, activeFilters) {
  if (!activeFilters || activeFilters.length === 0) return true;
  return activeFilters.every((id) => {
    const filter = FILTERS.find((f) => f.id === id);
    return filter ? filter.test(recipe) : true;
  });
}

/**
 * 장바구니 식재료를 냉장고에 합친 "구매 후" 냉장고를 만듭니다. (원본은 바꾸지 않음)
 * 같은 재료가 이미 있으면 수량을 더하고, 없으면 새 항목으로 추가합니다.
 */
export function mergeCartIntoFridge(fridge, cart) {
  const next = fridge.map((item) => ({ ...item }));

  for (const product of cart) {
    if (!product.isFood) continue;
    const name = (product.mappedName || '').trim();
    if (!name) continue;

    const index = next.findIndex((item) => item.name === name);
    if (index >= 0) {
      const item = next[index];
      next[index] = {
        ...item,
        amount: Math.round((item.amount + product.addAmount) * 100) / 100,
      };
    } else {
      next.push({
        id: `cart-${product.id}`,
        name,
        amount: product.addAmount,
        unit: product.addUnit,
      });
    }
  }

  return next;
}

/**
 * "요리 완료 · 쓴 재료 빼기" — 요리에 쓴 재료를 냉장고에서 실제로 차감합니다.
 * - 같은 단위: 필요 수량만큼 차감 (개수 단위는 최소 0.5)
 * - 다른 단위: 포장 하나(1단위) 차감
 * - 0 이하가 되면 냉장고에서 삭제
 */
export function cookRecipe(recipe, fridge) {
  const next = fridge.map((item) => ({ ...item }));
  const used = [];

  for (const ing of recipe.ingredients) {
    const index = next.findIndex((item) => item.name === ing.name);
    if (index < 0) continue;

    const item = next[index];
    let remain;
    if (item.unit === ing.unit && ing.amount != null) {
      const decrement = COUNT_UNITS.includes(item.unit) ? Math.max(ing.amount, 0.5) : ing.amount;
      remain = item.amount - decrement;
    } else {
      remain = item.amount - 1;
    }
    remain = Math.round(remain * 100) / 100;

    used.push(item.name);
    if (remain <= 0.01) {
      next.splice(index, 1);
    } else {
      next[index] = { ...item, amount: remain };
    }
  }

  return { fridge: next, used };
}

/**
 * 장바구니 분석 요약 (09 구매 후 추천)
 * - before/after: 장바구니를 사기 전/후에 만들 수 있는 요리 수
 * - unlocked: 장바구니 덕분에 새로 만들 수 있게 되는 요리와, 그 결정적 재료
 * - almostOneAway: 장바구니 덕분에 "한 가지만 더 사면" 되는 요리
 */
export function getShoppingSummary(fridge, cart) {
  const fridgeWithCart = mergeCartIntoFridge(fridge, cart);
  const before = RECIPES.map((recipe) => ({ recipe, ev: evaluateRecipe(recipe, fridge) }));
  const after = RECIPES.map((recipe) => ({ recipe, ev: evaluateRecipe(recipe, fridgeWithCart) }));

  const possibleBefore = before.filter((entry) => entry.ev.possible).length;
  const possibleAfter = after.filter((entry) => entry.ev.possible).length;

  const unlocked = [];
  const almostOneAway = [];

  after.forEach((entry, index) => {
    const prev = before[index];

    if (entry.ev.possible && !prev.ev.possible) {
      const prevMissingNames = prev.ev.missing.map((m) => m.name);
      const suppliedBy =
        prevMissingNames.find((name) =>
          cart.some((p) => p.isFood && p.mappedName.trim() === name),
        ) || prevMissingNames[0];
      unlocked.push({ recipe: entry.recipe, suppliedBy });
    }

    if (
      !entry.ev.possible &&
      entry.ev.missingCount === 1 &&
      entry.ev.missingCount < prev.ev.missingCount
    ) {
      almostOneAway.push({ recipe: entry.recipe, missingName: entry.ev.missing[0].name });
    }
  });

  return {
    fridgeWithCart,
    unlocked,
    almostOneAway,
    possibleBefore,
    possibleAfter,
    diff: possibleAfter - possibleBefore,
  };
}
