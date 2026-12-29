import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertSnakeCaseKeys,
  createTestServer,
  jsonRequest,
  makeFakeImage,
  multipartPayload,
} from './helpers.js';

/**
 * 피그마 9개 화면(01~09) 흐름을 하나의 서버에서 순서대로 통과시키는 E2E 테스트
 *   01 내 냉장고 → 02 촬영 → 03 인식 결과 → 01 저장
 *   → 04 바로 가능 → 06 레시피 상세 → 요리 완료(차감) → 01
 *   → 07 장보기 → 08 장바구니 분석 → 09 구매 후 추천 → 구매했어요 → 01
 */
test('전체 3개 기능 E2E 플로우: 냉장고 → 촬영 인식 → 요리 완료 → 장바구니 구매 후 추천', async () => {
  const app = await createTestServer();
  try {
    // ---------- 01 내 냉장고 ----------
    const home = await jsonRequest(app, 'GET', '/v1/ingredients?limit=50');
    assert.equal(home.statusCode, 200);
    assert.equal(home.body.data.length, 12);
    assert.deepEqual(home.body.summary, {
      total_count: 12,
      expiring_soon_count: 2,
      cookable_recipe_count: 5,
      recipe_counts: { ready: 5, almost: 4 },
    });

    // ---------- 02 카메라 촬영 → 03 인식 결과 확인 ----------
    const upload = await multipartPayload([
      { name: 'source', value: 'camera' },
      { name: 'images', filename: 'fridge-1.jpg', mimeType: 'image/jpeg', buffer: makeFakeImage(512) },
      { name: 'images', filename: 'fridge-2.jpg', mimeType: 'image/jpeg', buffer: makeFakeImage(768) },
    ]);
    const scanRes = await app.inject({
      method: 'POST',
      url: '/v1/fridge-scans',
      headers: upload.headers,
      payload: upload.payload,
    });
    assert.equal(scanRes.statusCode, 201);
    const scan = scanRes.json().data;
    assertSnakeCaseKeys(scanRes.json());
    assert.equal(scan.item_count, 9);
    assert.ok(scan.original_destroyed_at);
    assert.equal(/base64|data:image/i.test(scanRes.body), false);

    // 03 에서 버섯 수량을 2팩으로 고친 뒤 "내 냉장고에 저장"
    const mushroom = scan.items.find((item: any) => item.name === '버섯');
    assert.equal(mushroom.needs_review, true);
    const edited = await jsonRequest(
      app,
      'PATCH',
      `/v1/fridge-scans/${scan.id}/items/${mushroom.id}`,
      { amount: 2 },
    );
    assert.equal(edited.statusCode, 200);
    assert.equal(edited.body.data.items.find((item: any) => item.id === mushroom.id).needs_review, false);

    const committedScan = await jsonRequest(app, 'POST', `/v1/fridge-scans/${scan.id}/commit`);
    assert.equal(committedScan.statusCode, 200);
    assert.equal(committedScan.body.data.added_count, 0);
    assert.equal(committedScan.body.data.updated_count, 9);
    assert.equal(committedScan.body.data.summary.total_count, 12);

    // ---------- 01 로 돌아와서: 냉장고 요약 ----------
    const homeAfterScan = await jsonRequest(app, 'GET', '/v1/ingredients?limit=50');
    assert.equal(homeAfterScan.body.data.length, 12);
    assert.equal(
      homeAfterScan.body.data.find((item: any) => item.name === '버섯').amount,
      2,
    );
    assert.deepEqual(homeAfterScan.body.summary.recipe_counts, { ready: 5, almost: 4 });

    // ---------- 04 추천 · 바로 가능 ----------
    const readyList = await jsonRequest(app, 'GET', '/v1/recipes?tab=ready&limit=50');
    assert.equal(readyList.statusCode, 200);
    assert.deepEqual(readyList.body.counts, { ready: 5, almost: 4 });
    assert.deepEqual(
      readyList.body.data.map((recipe: any) => recipe.name),
      ['두부김치', '계란말이', '제육볶음', '양파 달걀국', '감자 우유 수프'],
    );

    // ---------- 06 레시피 상세 → 요리 완료 · 쓴 재료 빼기 ----------
    const detail = await jsonRequest(app, 'GET', '/v1/recipes/tofu-kimchi');
    assert.equal(detail.statusCode, 200);
    assert.equal(detail.body.data.status, 'possible');

    const completed = await jsonRequest(app, 'POST', '/v1/recipes/tofu-kimchi/complete');
    assert.equal(completed.statusCode, 200);
    const completion = completed.body.data;
    assert.deepEqual(
      completion.removed_ingredients.map((item: any) => item.name),
      ['두부', '김치', '대파'],
    );
    assert.deepEqual(
      completion.updated_ingredients.map((item: any) => [item.name, item.amount]),
      [['돼지고기', 150]],
    );
    assert.equal(completion.summary.total_count, 9);
    assert.deepEqual(completion.recipe_counts, { ready: 1, almost: 4 });

    // ---------- 07 장보기 → 08 장바구니 분석 결과 ----------
    const cartText = [
      '국산 대파 1단',
      '무항생제 계란 15구',
      '고사리 나물 200g',
      '살코기 참치캔 3입',
      '동물성 생크림 500ml',
      '주방세제 리필',
    ].join('\n');
    const importRes = await jsonRequest(app, 'POST', '/v1/cart-imports', {
      shared_text: cartText,
      mall: '쿠팡',
    });
    assert.equal(importRes.statusCode, 201);
    const cartImport = importRes.body.data;
    assert.equal(cartImport.product_count, 6);
    assert.equal(cartImport.food_ingredient_count, 5);
    assert.ok(cartImport.original_destroyed_at);

    // ---------- 09 구매 후 추천 (현재 냉장고 = 두부김치를 요리한 뒤 상태 기준) ----------
    const recommendations = await jsonRequest(
      app,
      'GET',
      `/v1/cart-imports/${cartImport.id}/recommendations`,
    );
    assert.equal(recommendations.statusCode, 200);
    const rec = recommendations.body.data;
    assert.equal(rec.before_ready_count, 1);
    assert.equal(rec.after_ready_count, 4);
    assert.equal(rec.delta_count, 3);
    assert.equal(rec.before_almost_count, 4);
    assert.equal(rec.after_almost_count, 5);
    assert.deepEqual(
      rec.newly_cookable.map((item: any) => [item.recipe_id, item.supplied_by]),
      [
        ['egg-roll', '대파'],
        ['onion-egg-soup', '대파'],
        ['pa-gaejang', '대파'],
      ],
    );
    assert.deepEqual(
      rec.one_more_needed.map((item: any) => [item.recipe_id, item.missing_name]),
      [['mushroom-cream-pasta', '파스타면']],
    );

    // ---------- 구매했어요 · 내 냉장고에 추가 → 01 ----------
    const purchase = await jsonRequest(app, 'POST', `/v1/cart-imports/${cartImport.id}/commit`);
    assert.equal(purchase.statusCode, 200);
    const purchaseData = purchase.body.data;
    // 대파(요리 후 없음)·고사리·참치캔·생크림 새로 추가 4개, 계란은 6 → 21 개로 합산
    assert.equal(purchaseData.added_count, 4);
    assert.equal(purchaseData.updated_count, 1);
    assert.equal(purchaseData.merged_count, 5);
    assert.deepEqual(
      purchaseData.updated_ingredients.map((item: any) => [
        item.name,
        item.previous_amount,
        item.amount,
        item.unit,
      ]),
      [['계란', 6, 21, '개']],
    );
    assert.equal(purchaseData.summary.total_count, 13);
    assert.equal(purchaseData.summary.expiring_soon_count, 1);
    assert.equal(purchaseData.summary.cookable_recipe_count, 4);
    assert.deepEqual(purchaseData.recipe_counts, { ready: 4, almost: 5 });

    // ---------- 01 최종 상태 ----------
    const finalFridge = await jsonRequest(app, 'GET', '/v1/ingredients?limit=50');
    assert.equal(finalFridge.body.data.length, 13);
    const finalNames = finalFridge.body.data.map((item: any) => item.name);
    for (const name of ['대파', '계란', '양파', '돼지고기', '버섯', '감자', '고사리', '참치캔', '생크림']) {
      assert.ok(finalNames.includes(name), `${name} 이 냉장고에 있어야 합니다.`);
    }
    for (const gone of ['두부', '김치']) {
      assert.equal(finalNames.includes(gone), false, `${gone} 은 요리 완료로 삭제된 상태여야 합니다.`);
    }
    const readyFinal = await jsonRequest(app, 'GET', '/v1/recipes?tab=ready&limit=50');
    assert.deepEqual(
      readyFinal.body.data.map((recipe: any) => recipe.name),
      ['계란말이', '양파 달걀국', '감자 우유 수프', '파개장'],
    );
  } finally {
    await app.close();
  }
});
