/**
 * 음식추천기 데모 시드 데이터
 * - `work/selectFood/src/data/appData.js` 의 값(초기 냉장고 12개 · 인식 결과 9개 · 레시피 9개 · 장바구니 6개)을
 *   숫자·단위·표시 이름까지 그대로 옮긴 것이다.
 * - 시드 데이터를 바꾸면 프론트엔드와 "바로 가능 5 / 거의 가능 4" 같은 수치가 함께 달라지므로
 *   반드시 work/selectFood 와 같이 수정한다.
 */

import type { Recipe, SupportedUnit } from '../../lib/recipe-engine.js';

/** 초기 냉장고 재료 (유통기한 임박 2개: 우유 D-1, 두부 D-2) */
export interface SeedFridgeItem {
  name: string;
  amount: number;
  unit: SupportedUnit;
  /** 오늘 기준 D-day. 없으면 유통기한 미입력 */
  dDay?: number;
}

export const INITIAL_FRIDGE_SEED: SeedFridgeItem[] = [
  { name: '우유', amount: 1, unit: '팩', dDay: 1 },
  { name: '두부', amount: 1, unit: '모', dDay: 2 },
  { name: '계란', amount: 6, unit: '개' },
  { name: '양파', amount: 2, unit: '개' },
  { name: '대파', amount: 1, unit: '단' },
  { name: '돼지고기', amount: 300, unit: 'g' },
  { name: '김치', amount: 1, unit: '통' },
  { name: '버섯', amount: 1, unit: '팩' },
  { name: '감자', amount: 2, unit: '개' },
  { name: '애호박', amount: 1, unit: '개' },
  { name: '당근', amount: 1, unit: '개' },
  { name: '양배추', amount: 1, unit: '통' },
];

/**
 * 카메라 촬영 분석 결과 (03 인식 결과 확인 · 목 비전 어댑터)
 * 피그마 목업은 8개만 보이지만 제목이 "재료 9개를 찾았어요"이므로 감자 2개를 9번째 항목으로 포함했다.
 * `needsCheck`(프론트) → API에서는 `needs_review`.
 */
export interface SeedRecognizedItem {
  /** 프론트엔드의 인식 항목 key (참고용, API id 는 uuid) */
  key: string;
  name: string;
  amount: number;
  unit: SupportedUnit;
  needsReview: boolean;
}

export const RECOGNIZED_ITEMS_SEED: SeedRecognizedItem[] = [
  { key: 'rec-egg', name: '계란', amount: 6, unit: '개', needsReview: false },
  { key: 'rec-milk', name: '우유', amount: 1, unit: '팩', needsReview: false },
  { key: 'rec-onion', name: '양파', amount: 2, unit: '개', needsReview: false },
  { key: 'rec-green-onion', name: '대파', amount: 1, unit: '단', needsReview: false },
  { key: 'rec-tofu', name: '두부', amount: 1, unit: '모', needsReview: false },
  { key: 'rec-pork', name: '돼지고기', amount: 300, unit: 'g', needsReview: false },
  { key: 'rec-kimchi', name: '김치', amount: 1, unit: '통', needsReview: true },
  { key: 'rec-mushroom', name: '버섯', amount: 1, unit: '팩', needsReview: true },
  { key: 'rec-potato', name: '감자', amount: 2, unit: '개', needsReview: false },
];

/**
 * 요리 레시피 9개
 * - initial 상태에서 "바로 가능 5개 / 거의 가능 4개"가 되도록 구성했다.
 * - optional: true 인 재료는 부족해도 요리를 만들 수 있지만, 상세 화면에서는 "부족"으로 표시한다.
 */
export const RECIPES_SEED: Recipe[] = [
  {
    id: 'tofu-kimchi',
    name: '두부김치',
    time: 20,
    difficulty: '쉬움',
    servings: 2,
    cuisine: '한식',
    diet: false,
    ingredients: [
      { name: '두부', amount: 1, unit: '모' },
      { name: '김치', amount: 0.25, unit: '포기' },
      { name: '돼지고기', amount: 150, unit: 'g' },
      { name: '대파', amount: 0.5, unit: '대' },
      { name: '참기름', optional: true },
    ],
    steps: [
      '두부를 끓는 물에 3분 데쳐 썰어 둔다.',
      '돼지고기와 김치를 팬에 볶는다.',
      '대파를 넣고 한 번 더 볶는다.',
      '접시에 두부와 볶은 김치를 담는다.',
    ],
  },
  {
    id: 'egg-roll',
    name: '계란말이',
    time: 15,
    difficulty: '쉬움',
    servings: 1,
    cuisine: '한식',
    diet: true,
    ingredients: [
      { name: '계란', amount: 3, unit: '개' },
      { name: '대파', amount: 0.25, unit: '대' },
      { name: '양파', amount: 0.25, unit: '개' },
    ],
    steps: [
      '계란을 풀어 잘게 썬 대파와 양파를 섞는다.',
      '약불에서 팬에 부쳐 돌돌 만다.',
      '한입 크기로 썰어 접시에 담는다.',
    ],
  },
  {
    id: 'jeyuk-bokkeum',
    name: '제육볶음',
    time: 25,
    difficulty: '보통',
    servings: 2,
    cuisine: '한식',
    diet: false,
    ingredients: [
      { name: '돼지고기', amount: 250, unit: 'g' },
      { name: '양파', amount: 1, unit: '개' },
      { name: '대파', amount: 0.5, unit: '대' },
      { name: '김치', amount: 0.125, unit: '포기' },
    ],
    steps: [
      '돼지고기를 김치와 함께 센 불에 볶는다.',
      '양파와 대파를 넣고 익힌다.',
      '양념을 넣고 마저 볶아 낸다.',
    ],
  },
  {
    id: 'onion-egg-soup',
    name: '양파 달걀국',
    time: 10,
    difficulty: '쉬움',
    servings: 1,
    cuisine: '한식',
    diet: true,
    ingredients: [
      { name: '양파', amount: 0.5, unit: '개' },
      { name: '계란', amount: 2, unit: '개' },
      { name: '대파', amount: 0.25, unit: '대' },
    ],
    steps: [
      '양파를 채 썰어 냄비에 볶는다.',
      '물을 붓고 끓으면 계란을 풀어 넣는다.',
      '대파를 넣고 한소끔 더 끓인다.',
    ],
  },
  {
    id: 'potato-milk-soup',
    name: '감자 우유 수프',
    time: 20,
    difficulty: '쉬움',
    servings: 2,
    cuisine: '양식',
    diet: false,
    ingredients: [
      { name: '감자', amount: 2, unit: '개' },
      { name: '양파', amount: 0.25, unit: '개' },
      { name: '우유', amount: 200, unit: 'ml' },
    ],
    steps: [
      '감자와 양파를 얇게 썰어 푹 삶는다.',
      '우유를 넣고 부드럽게 으깬다.',
      '소금으로 간을 맞춘다.',
    ],
  },
  {
    id: 'pa-gaejang',
    name: '파개장',
    time: 40,
    difficulty: '보통',
    servings: 2,
    cuisine: '한식',
    diet: false,
    ingredients: [
      { name: '대파', amount: 2, unit: '대' },
      { name: '고사리', amount: 100, unit: 'g' },
      { name: '양파', amount: 0.5, unit: '개' },
      { name: '버섯', amount: 0.5, unit: '팩' },
    ],
    steps: [
      '대파를 길게 썰어 기름에 노릇하게 볶는다.',
      '고사리와 버섯, 양파를 넣고 함께 끓인다.',
      '국물이 우러나면 간을 맞춘다.',
    ],
  },
  {
    id: 'kimchi-stew',
    name: '김치찌개',
    time: 25,
    difficulty: '쉬움',
    servings: 2,
    cuisine: '한식',
    diet: false,
    ingredients: [
      { name: '김치', amount: 0.25, unit: '포기' },
      { name: '참치캔', amount: 1, unit: '개' },
      { name: '두부', amount: 0.5, unit: '모' },
      { name: '대파', amount: 0.5, unit: '대' },
    ],
    steps: [
      '김치를 잘게 썰어 기름에 볶는다.',
      '참치캔과 물을 넣고 끓인다.',
      '두부와 대파를 넣고 한소끔 더 끓인다.',
    ],
  },
  {
    id: 'mushroom-cream-pasta',
    name: '버섯 크림파스타',
    time: 20,
    difficulty: '보통',
    servings: 1,
    cuisine: '양식',
    diet: false,
    ingredients: [
      { name: '버섯', amount: 0.5, unit: '팩' },
      { name: '생크림', amount: 200, unit: 'ml' },
      { name: '파스타면', amount: 100, unit: 'g' },
      { name: '양파', amount: 0.25, unit: '개' },
    ],
    steps: [
      '파스타면을 소금물에 삶는다.',
      '버섯과 양파를 크림에 졸인다.',
      '삶은 면을 넣고 버무린다.',
    ],
  },
  {
    id: 'tofu-jorim',
    name: '두부조림',
    time: 20,
    difficulty: '쉬움',
    servings: 2,
    cuisine: '한식',
    diet: true,
    ingredients: [
      { name: '두부', amount: 1, unit: '모' },
      { name: '양파', amount: 0.25, unit: '개' },
      { name: '대파', amount: 0.5, unit: '대' },
      { name: '고춧가루', amount: 1, unit: '큰술' },
    ],
    steps: [
      '두부를 노릇하게 구워 낸다.',
      '양파와 대파를 볶다가 고춧가루 양념을 더한다.',
      '두부를 넣고 자작하게 졸인다.',
    ],
  },
];

/** 장바구니·주문내역 캡처에서 읽어 온 상품 6개 (08 장바구니 분석 결과) */
export interface SeedCartItem {
  key: string;
  product: string;
  mappedName: string | null;
  isFood: boolean;
  addAmount: number;
  addUnit: SupportedUnit | null;
}

export const INITIAL_CART_SEED: SeedCartItem[] = [
  { key: 'p-green-onion', product: '국산 대파 1단', mappedName: '대파', isFood: true, addAmount: 1, addUnit: '단' },
  { key: 'p-egg', product: '무항생제 계란 15구', mappedName: '계란', isFood: true, addAmount: 15, addUnit: '개' },
  { key: 'p-bracken', product: '고사리 나물 200g', mappedName: '고사리', isFood: true, addAmount: 200, addUnit: 'g' },
  { key: 'p-tuna', product: '살코기 참치캔 3입', mappedName: '참치캔', isFood: true, addAmount: 3, addUnit: '개' },
  { key: 'p-cream', product: '동물성 생크림 500ml', mappedName: '생크림', isFood: true, addAmount: 500, addUnit: 'ml' },
  { key: 'p-detergent', product: '주방세제 리필', mappedName: null, isFood: false, addAmount: 0, addUnit: null },
];

/** 장보기 화면에서 고를 수 있는 쇼핑몰 (선택 표시용) */
export const SHOPPING_MALLS = ['쿠팡', '마켓컬리', 'G마켓', '기타 쇼핑몰'] as const;

export type ShoppingMall = (typeof SHOPPING_MALLS)[number];
