/**
 * 장바구니 캡처·공유 텍스트 파서 어댑터 (목 구현)
 * - 캡처 이미지는 메모리 버퍼에서만 읽고, 실제 OCR/LLM 연동 전까지는
 *   `work/selectFood/src/data/appData.js` 의 INITIAL_CART(상품 6개 → 식재료 5개)를 돌려준다.
 * - 공유 텍스트는 줄/쉼표 단위로 나눠 키워드 규칙으로 상품명 → 재료 매핑을 만든다.
 *   원문 텍스트는 어디에도 저장하지 않고 파싱 결과만 저장한다.
 */

import { AppError, unprocessable } from '../../lib/errors.js';
import type { SupportedUnit } from '../../lib/recipe-engine.js';
import { INITIAL_CART_SEED } from '../../repositories/data/seed.js';

export interface ParsedCartItem {
  productName: string;
  mappedName: string | null;
  isFoodIngredient: boolean;
  addAmount: number;
  addUnit: string | null;
}

export interface CartParserAdapter {
  readonly provider: string;
  analyzeImage(image: { buffer: Buffer; mimeType: string }): Promise<ParsedCartItem[]>;
  analyzeText(text: string): Promise<ParsedCartItem[]>;
}

export const MAX_CART_ITEMS = 50;
const MAX_PRODUCT_NAME_LENGTH = 120;

interface FoodRule {
  pattern: RegExp;
  mappedName: string;
  defaultAmount: number;
  defaultUnit: SupportedUnit;
  amountPattern: RegExp | null;
}

const FOOD_RULES: FoodRule[] = [
  { pattern: /대파|쪽파|실파/, mappedName: '대파', defaultAmount: 1, defaultUnit: '단', amountPattern: /(\d+(?:\.\d+)?)\s*(?:단|대|개)/ },
  { pattern: /계란|달걀/, mappedName: '계란', defaultAmount: 15, defaultUnit: '개', amountPattern: /(\d+)\s*(?:구|개|입)/ },
  { pattern: /고사리/, mappedName: '고사리', defaultAmount: 200, defaultUnit: 'g', amountPattern: /(\d+(?:\.\d+)?)\s*(?:g|그램)/i },
  { pattern: /참치/, mappedName: '참치캔', defaultAmount: 3, defaultUnit: '개', amountPattern: /(\d+)\s*(?:입|개|캔)/ },
  { pattern: /생크림|휘핑크림|크림/, mappedName: '생크림', defaultAmount: 500, defaultUnit: 'ml', amountPattern: /(\d+(?:\.\d+)?)\s*(?:ml|밀리리터)/i },
];

function parseLine(line: string): ParsedCartItem {
  const productName = line.slice(0, MAX_PRODUCT_NAME_LENGTH);
  for (const rule of FOOD_RULES) {
    if (!rule.pattern.test(productName)) continue;
    const amountMatch = rule.amountPattern ? rule.amountPattern.exec(productName) : null;
    const parsedAmount = amountMatch ? Number(amountMatch[1]) : rule.defaultAmount;
    const amount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : rule.defaultAmount;
    return {
      productName,
      mappedName: rule.mappedName,
      isFoodIngredient: true,
      addAmount: amount,
      addUnit: rule.defaultUnit,
    };
  }
  // 식재료가 아닌 생활용품 등으로 판단
  return {
    productName,
    mappedName: null,
    isFoodIngredient: false,
    addAmount: 0,
    addUnit: null,
  };
}

export class MockCartParserAdapter implements CartParserAdapter {
  readonly provider = 'mock';

  async analyzeImage(_image: { buffer: Buffer; mimeType: string }): Promise<ParsedCartItem[]> {
    return INITIAL_CART_SEED.map((seed) => ({
      productName: seed.product,
      mappedName: seed.mappedName,
      isFoodIngredient: seed.isFood,
      addAmount: seed.addAmount,
      addUnit: seed.addUnit,
    }));
  }

  async analyzeText(text: string): Promise<ParsedCartItem[]> {
    const lines = text
      .split(/\r?\n|,|·/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    if (lines.length === 0) {
      throw unprocessable('EMPTY_CART_TEXT', '공유한 텍스트에서 상품을 찾지 못했습니다.', null);
    }
    if (lines.length > MAX_CART_ITEMS) {
      throw new AppError(422, 'TOO_MANY_CART_ITEMS', `장바구니 상품은 한 번에 ${MAX_CART_ITEMS}개까지 분석할 수 있습니다.`, {
        max_items: MAX_CART_ITEMS,
      });
    }
    return lines.map(parseLine);
  }
}

export function createCartParserAdapter(): CartParserAdapter {
  return new MockCartParserAdapter();
}
