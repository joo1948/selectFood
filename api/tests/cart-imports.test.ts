import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertErrorEnvelope,
  assertSnakeCaseKeys,
  createTestServer,
  isIsoUtc,
  jsonRequest,
  makeFakeImage,
  multipartPayload,
} from './helpers.js';

const SHARED_CART_TEXT = [
  '국산 대파 1단',
  '무항생제 계란 15구',
  '고사리 나물 200g',
  '살코기 참치캔 3입',
  '동물성 생크림 500ml',
  '주방세제 리필',
].join('\n');

async function createImportFromText(app: any) {
  const res = await jsonRequest(app, 'POST', '/v1/cart-imports', {
    shared_text: SHARED_CART_TEXT,
    mall: '쿠팡',
  });
  assert.equal(res.statusCode, 201);
  return res.body.data;
}

test('POST /v1/cart-imports (공유 텍스트) → 상품 6개 → 식재료 5개 매핑 · original_destroyed_at', async () => {
  const app = await createTestServer();
  try {
    const res = await jsonRequest(app, 'POST', '/v1/cart-imports', {
      shared_text: SHARED_CART_TEXT,
      mall: '쿠팡',
    });
    assert.equal(res.statusCode, 201);
    assertSnakeCaseKeys(res.body);
    const cartImport = res.body.data;

    assert.equal(cartImport.status, 'ANALYZED');
    assert.equal(cartImport.source, 'share_text');
    assert.equal(cartImport.mall, '쿠팡');
    assert.ok(isIsoUtc(cartImport.original_destroyed_at));
    assert.equal(cartImport.committed_at, null);
    assert.equal(cartImport.product_count, 6);
    assert.equal(cartImport.food_ingredient_count, 5);
    assert.equal(cartImport.items.length, 6);

    assert.deepEqual(
      cartImport.items.map((item: any) => [
        item.product_name,
        item.mapped_name,
        item.is_food_ingredient,
        item.add_amount,
        item.add_unit,
      ]),
      [
        ['국산 대파 1단', '대파', true, 1, '단'],
        ['무항생제 계란 15구', '계란', true, 15, '개'],
        ['고사리 나물 200g', '고사리', true, 200, 'g'],
        ['살코기 참치캔 3입', '참치캔', true, 3, '개'],
        ['동물성 생크림 500ml', '생크림', true, 500, 'ml'],
        ['주방세제 리필', null, false, 0, null],
      ],
    );
    // 원문 텍스트·캡처 이미지는 저장·응답하지 않는다
    assert.equal('shared_text' in cartImport, false);
    assert.equal(/base64/i.test(res.body), false);

    // 조회 API 로도 같은 결과
    const fetched = await jsonRequest(app, 'GET', `/v1/cart-imports/${cartImport.id}`);
    assert.equal(fetched.statusCode, 200);
    assert.deepEqual(fetched.body.data, cartImport);

    const missing = await jsonRequest(
      app,
      'GET',
      '/v1/cart-imports/99999999-9999-4999-8999-999999999999',
    );
    assert.equal(missing.statusCode, 404);
    assertErrorEnvelope(missing.body, { statusCode: 404, code: 'CART_IMPORT_NOT_FOUND' });
  } finally {
    await app.close();
  }
});

test('POST /v1/cart-imports (캡처 업로드 multipart) → 같은 6개/5개 매핑 · mall 필드', async () => {
  const app = await createTestServer();
  try {
    const { payload, headers } = await multipartPayload([
      { name: 'mall', value: '마켓컬리' },
      { name: 'image', filename: 'cart.png', mimeType: 'image/png', buffer: makeFakeImage(512) },
    ]);
    const res = await app.inject({ method: 'POST', url: '/v1/cart-imports', headers, payload });
    assert.equal(res.statusCode, 201);
    const body = res.json();
    assertSnakeCaseKeys(body);
    const cartImport = body.data;
    assert.equal(cartImport.source, 'capture');
    assert.equal(cartImport.mall, '마켓컬리');
    assert.ok(isIsoUtc(cartImport.original_destroyed_at));
    assert.equal(cartImport.product_count, 6);
    assert.equal(cartImport.food_ingredient_count, 5);
    assert.deepEqual(
      cartImport.items.map((item: any) => item.mapped_name),
      ['대파', '계란', '고사리', '참치캔', '생크림', null],
    );
    // 원본 이미지 데이터는 응답에 없다
    assert.equal(/base64/i.test(res.body), false);
    assert.equal(/data:image/i.test(res.body), false);

    // 잘못된 mall → 400
    const badMall = await jsonRequest(app, 'POST', '/v1/cart-imports', {
      shared_text: SHARED_CART_TEXT,
      mall: '네이버쇼핑',
    });
    assert.equal(badMall.statusCode, 400);
    assertErrorEnvelope(badMall.body, { statusCode: 400, code: 'VALIDATION_ERROR' });

    // 잘못된 이미지 형식 → 415
    const badFile = await multipartPayload([
      { name: 'image', filename: 'cart.txt', mimeType: 'text/plain', buffer: Buffer.from('x') },
    ]);
    const badFileRes = await app.inject({
      method: 'POST',
      url: '/v1/cart-imports',
      headers: badFile.headers,
      payload: badFile.payload,
    });
    assert.equal(badFileRes.statusCode, 415);
    assertErrorEnvelope(badFileRes.json(), { statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE' });
  } finally {
    await app.close();
  }
});

test('GET /v1/cart-imports/:id/recommendations → 초기: before 5 → after 7 (+2) · 파개장·김치찌개 · 버섯 크림파스타 부족 파스타면', async () => {
  const app = await createTestServer();
  try {
    const cartImport = await createImportFromText(app);
    const res = await jsonRequest(app, 'GET', `/v1/cart-imports/${cartImport.id}/recommendations`);
    assert.equal(res.statusCode, 200);
    assertSnakeCaseKeys(res.body);
    const data = res.body.data;

    assert.equal(data.import_id, cartImport.id);
    assert.equal(data.before_ready_count, 5);
    assert.equal(data.after_ready_count, 7);
    assert.equal(data.delta_count, 2);
    assert.equal(data.before_almost_count, 4);
    assert.equal(data.after_almost_count, 2);
    assert.equal(data.food_ingredient_count, 5);
    assert.equal(data.committed, false);

    assert.deepEqual(
      data.newly_cookable.map((item: any) => [
        item.recipe_id,
        item.name,
        item.supplied_by,
        item.message,
      ]),
      [
        ['pa-gaejang', '파개장', '고사리', '장바구니의 고사리로 완성'],
        ['kimchi-stew', '김치찌개', '참치캔', '장바구니의 참치캔으로 완성'],
      ],
    );
    assert.deepEqual(
      data.one_more_needed.map((item: any) => [
        item.recipe_id,
        item.name,
        item.missing_name,
        item.message,
      ]),
      [['mushroom-cream-pasta', '버섯 크림파스타', '파스타면', '부족: 파스타면']],
    );
  } finally {
    await app.close();
  }
});

test('PATCH items → 매핑 수정·제외할 때마다 추천이 실시간으로 다시 계산된다', async () => {
  const app = await createTestServer();
  try {
    const cartImport = await createImportFromText(app);
    const byProduct = (name: string) =>
      cartImport.items.find((item: any) => item.product_name === name);

    // 1) 고사리 → 취나물 로 바꾸면 파개장은 새로 가능해지지 않고, 김치찌개만 남는다
    const bracken = byProduct('고사리 나물 200g');
    const renamed = await jsonRequest(
      app,
      'PATCH',
      `/v1/cart-imports/${cartImport.id}/items/${bracken.id}`,
      { mapped_name: '취나물' },
    );
    assert.equal(renamed.statusCode, 200);
    assert.equal(
      renamed.body.data.items.find((item: any) => item.id === bracken.id).mapped_name,
      '취나물',
    );
    assert.equal(renamed.body.data.food_ingredient_count, 5);

    const afterRename = await jsonRequest(
      app,
      'GET',
      `/v1/cart-imports/${cartImport.id}/recommendations`,
    );
    assert.equal(afterRename.body.data.before_ready_count, 5);
    assert.equal(afterRename.body.data.after_ready_count, 6);
    assert.equal(afterRename.body.data.delta_count, 1);
    assert.deepEqual(
      afterRename.body.data.newly_cookable.map((item: any) => item.name),
      ['김치찌개'],
    );
    // 버섯 크림파스타는 여전히 생크림 공급 덕분에 "하나만 더 사면" 이다
    assert.deepEqual(
      afterRename.body.data.one_more_needed.map((item: any) => [item.name, item.missing_name]),
      [['버섯 크림파스타', '파스타면']],
    );

    // 2) 다시 고사리로 되돌리면 원래 수치로 돌아온다
    const restored = await jsonRequest(
      app,
      'PATCH',
      `/v1/cart-imports/${cartImport.id}/items/${bracken.id}`,
      { mapped_name: '고사리' },
    );
    assert.equal(restored.statusCode, 200);
    const afterRestore = await jsonRequest(
      app,
      'GET',
      `/v1/cart-imports/${cartImport.id}/recommendations`,
    );
    assert.equal(afterRestore.body.data.delta_count, 2);
    assert.equal(afterRestore.body.data.after_ready_count, 7);

    // 3) 생크림을 식재료에서 제외하면 식재료 4개, "하나만 더 사면" 이 사라진다
    const cream = byProduct('동물성 생크림 500ml');
    const excluded = await jsonRequest(
      app,
      'PATCH',
      `/v1/cart-imports/${cartImport.id}/items/${cream.id}`,
      { is_food_ingredient: false },
    );
    assert.equal(excluded.statusCode, 200);
    assert.equal(excluded.body.data.food_ingredient_count, 4);
    const excludedItem = excluded.body.data.items.find((item: any) => item.id === cream.id);
    assert.equal(excludedItem.is_food_ingredient, false);
    // 다시 식재료로 되돌릴 수 있게 매핑 이름은 보존된다 (selectFood 와 동일)
    assert.equal(excludedItem.mapped_name, '생크림');

    const afterExclude = await jsonRequest(
      app,
      'GET',
      `/v1/cart-imports/${cartImport.id}/recommendations`,
    );
    assert.equal(afterExclude.body.data.food_ingredient_count, 4);
    assert.equal(afterExclude.body.data.after_ready_count, 7);
    assert.deepEqual(afterExclude.body.data.one_more_needed, []);

    // 4) 다시 식재료로 되돌리면 수량·단위를 새로 입력하지 않아도 된다
    const included = await jsonRequest(
      app,
      'PATCH',
      `/v1/cart-imports/${cartImport.id}/items/${cream.id}`,
      { is_food_ingredient: true },
    );
    assert.equal(included.statusCode, 200);
    assert.equal(included.body.data.food_ingredient_count, 5);
    const afterInclude = await jsonRequest(
      app,
      'GET',
      `/v1/cart-imports/${cartImport.id}/recommendations`,
    );
    assert.deepEqual(
      afterInclude.body.data.one_more_needed.map((item: any) => item.missing_name),
      ['파스타면'],
    );

    // 5) 식재료가 아닌 상품(주방세제)을 식재료로 바꾸려면 이름·수량·단위가 필요하다
    const detergent = byProduct('주방세제 리필');
    const noName = await jsonRequest(
      app,
      'PATCH',
      `/v1/cart-imports/${cartImport.id}/items/${detergent.id}`,
      { is_food_ingredient: true },
    );
    assert.equal(noName.statusCode, 422);
    assertErrorEnvelope(noName.body, { statusCode: 422, code: 'MAPPED_NAME_REQUIRED' });

    const noAmount = await jsonRequest(
      app,
      'PATCH',
      `/v1/cart-imports/${cartImport.id}/items/${detergent.id}`,
      { is_food_ingredient: true, mapped_name: '수세미' },
    );
    assert.equal(noAmount.statusCode, 422);
    assertErrorEnvelope(noAmount.body, { statusCode: 422, code: 'ADD_AMOUNT_REQUIRED' });

    const asFood = await jsonRequest(
      app,
      'PATCH',
      `/v1/cart-imports/${cartImport.id}/items/${detergent.id}`,
      { is_food_ingredient: true, mapped_name: '수세미', add_amount: 1, add_unit: '개' },
    );
    assert.equal(asFood.statusCode, 200);
    assert.equal(asFood.body.data.food_ingredient_count, 6);

    // 6) 식재료 이름을 비우면 422
    const egg = byProduct('무항생제 계란 15구');
    const emptyName = await jsonRequest(
      app,
      'PATCH',
      `/v1/cart-imports/${cartImport.id}/items/${egg.id}`,
      { mapped_name: '' },
    );
    assert.equal(emptyName.statusCode, 422);
    assertErrorEnvelope(emptyName.body, { statusCode: 422, code: 'MAPPED_NAME_REQUIRED' });

    // 7) 입력 검증 오류와 없는 항목/없는 분석 결과
    const badUnit = await jsonRequest(
      app,
      'PATCH',
      `/v1/cart-imports/${cartImport.id}/items/${egg.id}`,
      { add_unit: '스푼' },
    );
    assert.equal(badUnit.statusCode, 400);
    assertErrorEnvelope(badUnit.body, { statusCode: 400, code: 'VALIDATION_ERROR' });

    const emptyBody = await jsonRequest(
      app,
      'PATCH',
      `/v1/cart-imports/${cartImport.id}/items/${egg.id}`,
      {},
    );
    assert.equal(emptyBody.statusCode, 400);

    const missingItem = await jsonRequest(
      app,
      'PATCH',
      `/v1/cart-imports/${cartImport.id}/items/99999999-9999-4999-8999-999999999999`,
      { add_amount: 2 },
    );
    assert.equal(missingItem.statusCode, 404);
    assertErrorEnvelope(missingItem.body, { statusCode: 404, code: 'CART_IMPORT_ITEM_NOT_FOUND' });

    const missingImport = await jsonRequest(
      app,
      'GET',
      '/v1/cart-imports/99999999-9999-4999-8999-999999999999/recommendations',
    );
    assert.equal(missingImport.statusCode, 404);
    assertErrorEnvelope(missingImport.body, { statusCode: 404, code: 'CART_IMPORT_NOT_FOUND' });
  } finally {
    await app.close();
  }
});

test('POST /v1/cart-imports/:id/commit → 기존 재료 합산 + 신규 추가, 냉장고 15개 · ready 7 / almost 2', async () => {
  const app = await createTestServer();
  try {
    const cartImport = await createImportFromText(app);

    const res = await jsonRequest(app, 'POST', `/v1/cart-imports/${cartImport.id}/commit`);
    assert.equal(res.statusCode, 200);
    assertSnakeCaseKeys(res.body);
    const data = res.body.data;

    assert.equal(data.import_id, cartImport.id);
    assert.equal(data.status, 'COMMITTED');
    assert.ok(isIsoUtc(data.committed_at));
    assert.equal(data.purchased_item_count, 5);
    assert.equal(data.added_count, 3);
    assert.equal(data.updated_count, 2);
    assert.equal(data.merged_count, 5);

    assert.deepEqual(
      data.added_ingredients.map((item: any) => [item.name, item.amount, item.unit]),
      [
        ['고사리', 200, 'g'],
        ['참치캔', 3, '개'],
        ['생크림', 500, 'ml'],
      ],
    );
    assert.deepEqual(
      data.updated_ingredients.map((item: any) => [
        item.name,
        item.previous_amount,
        item.added_amount,
        item.amount,
        item.unit,
      ]),
      [
        ['대파', 1, 1, 2, '단'],
        ['계란', 6, 15, 21, '개'],
      ],
    );

    // 냉장고 12개 + 신규 3개 = 15개 · 바로 가능 7 / 거의 가능 2
    assert.equal(data.summary.total_count, 15);
    assert.equal(data.summary.expiring_soon_count, 2);
    assert.equal(data.summary.cookable_recipe_count, 7);
    assert.deepEqual(data.summary.recipe_counts, { ready: 7, almost: 2 });
    assert.deepEqual(data.recipe_counts, { ready: 7, almost: 2 });

    const fridge = await jsonRequest(app, 'GET', '/v1/ingredients?limit=50');
    assert.equal(fridge.body.data.length, 15);
    assert.deepEqual(fridge.body.summary.recipe_counts, { ready: 7, almost: 2 });
    const byName = new Map(fridge.body.data.map((item: any) => [item.name, item]));
    assert.equal((byName.get('대파') as any).amount, 2);
    assert.equal((byName.get('대파') as any).unit, '단');
    assert.equal((byName.get('계란') as any).amount, 21);
    assert.equal((byName.get('고사리') as any).amount, 200);
    assert.equal((byName.get('고사리') as any).unit, 'g');
    assert.equal((byName.get('참치캔') as any).amount, 3);
    assert.equal((byName.get('생크림') as any).amount, 500);
    assert.equal((byName.get('생크림') as any).unit, 'ml');
    // 기존 유통기한 정보는 합산 후에도 유지된다
    assert.equal((byName.get('우유') as any).d_day, 1);
    assert.equal((byName.get('두부') as any).d_day, 2);
    // 주방세제는 추가되지 않는다
    assert.equal(byName.has('주방세제'), false);

    // 구매 후 추천은 before=after (이미 냉장고에 반영됨)
    const recommendations = await jsonRequest(
      app,
      'GET',
      `/v1/cart-imports/${cartImport.id}/recommendations`,
    );
    assert.equal(recommendations.statusCode, 200);
    assert.equal(recommendations.body.data.committed, true);
    assert.equal(recommendations.body.data.before_ready_count, 7);
    assert.equal(recommendations.body.data.after_ready_count, 7);
    assert.equal(recommendations.body.data.delta_count, 0);
    assert.deepEqual(recommendations.body.data.newly_cookable, []);
    assert.deepEqual(recommendations.body.data.one_more_needed, []);

    // commit 후에는 다시 commit / 수정 불가
    const again = await jsonRequest(app, 'POST', `/v1/cart-imports/${cartImport.id}/commit`);
    assert.equal(again.statusCode, 409);
    assertErrorEnvelope(again.body, { statusCode: 409, code: 'CART_IMPORT_ALREADY_COMMITTED' });

    const patchAfter = await jsonRequest(
      app,
      'PATCH',
      `/v1/cart-imports/${cartImport.id}/items/${cartImport.items[0].id}`,
      { mapped_name: '쪽파' },
    );
    assert.equal(patchAfter.statusCode, 409);
    assertErrorEnvelope(patchAfter.body, { statusCode: 409, code: 'CART_IMPORT_ALREADY_COMMITTED' });
  } finally {
    await app.close();
  }
});

test('모든 상품을 식재료에서 제외하면 commit 은 422, 잘못된 텍스트 입력은 4xx', async () => {
  const app = await createTestServer();
  try {
    const cartImport = await createImportFromText(app);
    for (const item of cartImport.items) {
      if (!item.is_food_ingredient) continue;
      const res = await jsonRequest(
        app,
        'PATCH',
        `/v1/cart-imports/${cartImport.id}/items/${item.id}`,
        { is_food_ingredient: false },
      );
      assert.equal(res.statusCode, 200);
    }
    const list = await jsonRequest(app, 'GET', `/v1/cart-imports/${cartImport.id}`);
    assert.equal(list.body.data.food_ingredient_count, 0);

    const recommendations = await jsonRequest(
      app,
      'GET',
      `/v1/cart-imports/${cartImport.id}/recommendations`,
    );
    assert.equal(recommendations.body.data.food_ingredient_count, 0);
    assert.equal(recommendations.body.data.before_ready_count, 5);
    assert.equal(recommendations.body.data.after_ready_count, 5);
    assert.equal(recommendations.body.data.delta_count, 0);
    assert.deepEqual(recommendations.body.data.newly_cookable, []);
    assert.deepEqual(recommendations.body.data.one_more_needed, []);

    const commit = await jsonRequest(app, 'POST', `/v1/cart-imports/${cartImport.id}/commit`);
    assert.equal(commit.statusCode, 422);
    assertErrorEnvelope(commit.body, { statusCode: 422, code: 'NO_FOOD_INGREDIENTS' });

    const fridge = await jsonRequest(app, 'GET', '/v1/ingredients?limit=50');
    assert.equal(fridge.body.data.length, 12);

    // 공유 텍스트 입력 오류
    const empty = await jsonRequest(app, 'POST', '/v1/cart-imports', { shared_text: '' });
    assert.equal(empty.statusCode, 400);
    assertErrorEnvelope(empty.body, { statusCode: 400, code: 'VALIDATION_ERROR' });

    const noText = await jsonRequest(app, 'POST', '/v1/cart-imports', {});
    assert.equal(noText.statusCode, 400);
    assertErrorEnvelope(noText.body, { statusCode: 400, code: 'VALIDATION_ERROR' });

    const blankLines = await jsonRequest(app, 'POST', '/v1/cart-imports', {
      shared_text: '   \n  \n',
    });
    assert.equal(blankLines.statusCode, 422);
    assertErrorEnvelope(blankLines.body, { statusCode: 422, code: 'EMPTY_CART_TEXT' });
  } finally {
    await app.close();
  }
});
