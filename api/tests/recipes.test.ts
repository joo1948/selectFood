import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, todayKst } from '../src/lib/date.js';
import {
  assertErrorEnvelope,
  assertSnakeCaseKeys,
  createTestServer,
  isIsoUtc,
  jsonRequest,
} from './helpers.js';

test('GET /v1/recipes?tab=ready → 바로 가능 5개 · counts {ready:5, almost:4}', async () => {
  const app = await createTestServer();
  try {
    const res = await jsonRequest(app, 'GET', '/v1/recipes?tab=ready');
    assert.equal(res.statusCode, 200);
    assertSnakeCaseKeys(res.body);
    assert.deepEqual(res.body.counts, { ready: 5, almost: 4 });
    assert.equal(res.body.next_cursor, null);
    assert.deepEqual(
      res.body.data.map((recipe: any) => recipe.name),
      ['두부김치', '계란말이', '제육볶음', '양파 달걀국', '감자 우유 수프'],
    );

    for (const recipe of res.body.data) {
      assert.equal(recipe.status, 'possible');
      assert.equal(recipe.possible, true);
      assert.equal(recipe.missing_count, 0);
      assert.deepEqual(recipe.missing_ingredients, []);
    }

    const today = todayKst();
    const tofuKimchi = res.body.data[0];
    assert.equal(tofuKimchi.time_minutes, 20);
    assert.equal(tofuKimchi.difficulty, '쉬움');
    assert.equal(tofuKimchi.servings, 2);
    assert.deepEqual(tofuKimchi.tags, ['korean']);
    assert.equal(tofuKimchi.expiring_ingredients_used.length, 1);
    assert.equal(tofuKimchi.expiring_ingredients_used[0].name, '두부');
    assert.equal(tofuKimchi.expiring_ingredients_used[0].d_day, 2);
    assert.equal(tofuKimchi.expiring_ingredients_used[0].expires_on, addDays(today, 2));

    const potatoSoup = res.body.data[4];
    assert.deepEqual(
      potatoSoup.expiring_ingredients_used.map((item: any) => item.name),
      ['우유'],
    );
    assert.equal(potatoSoup.expiring_ingredients_used[0].d_day, 1);
    assert.deepEqual(potatoSoup.tags, []);
  } finally {
    await app.close();
  }
});

test('GET /v1/recipes?tab=almost → 거의 가능 4개와 부족 재료', async () => {
  const app = await createTestServer();
  try {
    const res = await jsonRequest(app, 'GET', '/v1/recipes?tab=almost');
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.counts, { ready: 5, almost: 4 });
    assert.deepEqual(
      res.body.data.map((recipe: any) => recipe.name),
      ['파개장', '김치찌개', '버섯 크림파스타', '두부조림'],
    );

    const byName = new Map(res.body.data.map((recipe: any) => [recipe.name, recipe]));
    assert.deepEqual((byName.get('파개장') as any).missing_ingredients, [
      { name: '고사리', amount: 100, unit: 'g' },
    ]);
    assert.deepEqual((byName.get('김치찌개') as any).missing_ingredients, [
      { name: '참치캔', amount: 1, unit: '개' },
    ]);
    assert.deepEqual((byName.get('버섯 크림파스타') as any).missing_ingredients, [
      { name: '생크림', amount: 200, unit: 'ml' },
      { name: '파스타면', amount: 100, unit: 'g' },
    ]);
    assert.deepEqual((byName.get('두부조림') as any).missing_ingredients, [
      { name: '고춧가루', amount: 1, unit: '큰술' },
    ]);

    for (const recipe of res.body.data) {
      assert.equal(recipe.status, 'almost');
      assert.equal(recipe.possible, false);
      assert.equal(recipe.missing_count, recipe.missing_ingredients.length);
    }

    // 유통기한 임박 재료를 쓰는 거의 가능 요리
    assert.deepEqual(
      (byName.get('김치찌개') as any).expiring_ingredients_used.map((item: any) => item.name),
      ['두부'],
    );
    assert.deepEqual(
      (byName.get('두부조림') as any).expiring_ingredients_used.map((item: any) => item.name),
      ['두부'],
    );
  } finally {
    await app.close();
  }
});

test('태그 필터: 한국어 태그·필터 id 모두 허용, 조건을 모두 만족하는 요리만', async () => {
  const app = await createTestServer();
  try {
    const oneServing = await jsonRequest(app, 'GET', '/v1/recipes?tab=ready&tags=1인분');
    assert.equal(oneServing.statusCode, 200);
    assert.deepEqual(
      oneServing.body.data.map((recipe: any) => recipe.name),
      ['계란말이', '양파 달걀국'],
    );
    assert.deepEqual(oneServing.body.counts, { ready: 2, almost: 1 });

    const almostOneServing = await jsonRequest(app, 'GET', '/v1/recipes?tab=almost&tags=one');
    assert.deepEqual(
      almostOneServing.body.data.map((recipe: any) => recipe.name),
      ['버섯 크림파스타'],
    );

    const diet = await jsonRequest(app, 'GET', '/v1/recipes?tab=almost&tags=다이어트');
    assert.deepEqual(
      diet.body.data.map((recipe: any) => recipe.name),
      ['두부조림'],
    );

    const koreanOne = await jsonRequest(app, 'GET', '/v1/recipes?tab=ready&tags=한식,1인분');
    assert.deepEqual(
      koreanOne.body.data.map((recipe: any) => recipe.name),
      ['계란말이', '양파 달걀국'],
    );
    assert.deepEqual(koreanOne.body.counts, { ready: 2, almost: 0 });

    const time15 = await jsonRequest(app, 'GET', '/v1/recipes?tab=ready&tags=15분_이내,time15');
    assert.deepEqual(
      time15.body.data.map((recipe: any) => recipe.name),
      ['계란말이', '양파 달걀국'],
    );

    const korean = await jsonRequest(app, 'GET', '/v1/recipes?tab=ready&tags=한식');
    assert.deepEqual(korean.body.counts, { ready: 4, almost: 3 });

    const unknownTag = await jsonRequest(app, 'GET', '/v1/recipes?tab=ready&tags=매운맛');
    assert.equal(unknownTag.statusCode, 400);
    const error = assertErrorEnvelope(unknownTag.body, { statusCode: 400, code: 'VALIDATION_ERROR' });
    assert.equal(error.details.issues[0].path, 'tags');

    const badTab = await jsonRequest(app, 'GET', '/v1/recipes?tab=maybe');
    assert.equal(badTab.statusCode, 400);
    assertErrorEnvelope(badTab.body, { statusCode: 400, code: 'VALIDATION_ERROR' });
  } finally {
    await app.close();
  }
});

test('레시피 목록 커서 페이지네이션 (limit=2)', async () => {
  const app = await createTestServer();
  try {
    const names: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const url: string =
        '/v1/recipes?tab=almost&limit=2' + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : '');
      const res: { statusCode: number; body: any } = await jsonRequest(app, 'GET', url);
      assert.equal(res.statusCode, 200);
      names.push(...res.body.data.map((recipe: any) => recipe.name));
      assert.deepEqual(res.body.counts, { ready: 5, almost: 4 });
      cursor = res.body.next_cursor as string | null;
      pages += 1;
      assert.ok(pages <= 5, '페이지가 끝나지 않았습니다.');
    } while (cursor);

    assert.equal(pages, 2);
    assert.deepEqual(names, ['파개장', '김치찌개', '버섯 크림파스타', '두부조림']);
  } finally {
    await app.close();
  }
});

test('GET /v1/recipes/:id → 재료별 in_stock · missing · optional, 조리 순서', async () => {
  const app = await createTestServer();
  try {
    const res = await jsonRequest(app, 'GET', '/v1/recipes/tofu-kimchi');
    assert.equal(res.statusCode, 200);
    assertSnakeCaseKeys(res.body);
    const recipe = res.body.data;
    assert.equal(recipe.id, 'tofu-kimchi');
    assert.equal(recipe.name, '두부김치');
    assert.equal(recipe.time_minutes, 20);
    assert.equal(recipe.difficulty, '쉬움');
    assert.equal(recipe.servings, 2);
    assert.equal(recipe.cuisine, '한식');
    assert.equal(recipe.status, 'possible');
    assert.equal(recipe.nutrition, null);
    assert.equal(recipe.steps.length, 4);
    assert.equal(recipe.steps[0], '두부를 끓는 물에 3분 데쳐 썰어 둔다.');

    const ingredients = new Map(recipe.ingredients.map((ing: any) => [ing.name, ing]));
    const tofu = ingredients.get('두부') as any;
    assert.equal(tofu.status, 'in_stock');
    assert.equal(tofu.owned, true);
    assert.equal(tofu.owned_amount, 1);
    assert.equal(tofu.owned_unit, '모');
    assert.equal(tofu.optional, false);

    // 단위가 달라도(김치 1통 vs 1/4포기) 한 포장이 있으면 보유로 본다
    assert.equal((ingredients.get('김치') as any).status, 'in_stock');
    assert.equal((ingredients.get('대파') as any).status, 'in_stock');

    const sesameOil = ingredients.get('참기름') as any;
    assert.equal(sesameOil.optional, true);
    assert.equal(sesameOil.status, 'optional');
    assert.equal(sesameOil.owned, false);

    const almost = await jsonRequest(app, 'GET', '/v1/recipes/pa-gaejang');
    assert.equal(almost.body.data.status, 'almost');
    const paIngredients = new Map(almost.body.data.ingredients.map((ing: any) => [ing.name, ing]));
    assert.equal((paIngredients.get('고사리') as any).status, 'missing');
    assert.equal((paIngredients.get('고사리') as any).owned, false);
    assert.equal((paIngredients.get('대파') as any).status, 'in_stock');

    const missing = await jsonRequest(app, 'GET', '/v1/recipes/no-such-recipe');
    assert.equal(missing.statusCode, 404);
    assertErrorEnvelope(missing.body, { statusCode: 404, code: 'RECIPE_NOT_FOUND' });

    const badId = await jsonRequest(app, 'GET', '/v1/recipes/Bad_ID');
    assert.equal(badId.statusCode, 400);
    assertErrorEnvelope(badId.body, { statusCode: 400, code: 'VALIDATION_ERROR' });
  } finally {
    await app.close();
  }
});

test('POST /v1/recipes/tofu-kimchi/complete → 두부·김치·대파 제거, 돼지고기 300g → 150g', async () => {
  const app = await createTestServer();
  try {
    const before = await jsonRequest(app, 'GET', '/v1/ingredients?limit=50');
    const beforeIds = new Map(before.body.data.map((item: any) => [item.name, item.id]));

    const res = await jsonRequest(app, 'POST', '/v1/recipes/tofu-kimchi/complete');
    assert.equal(res.statusCode, 200);
    assertSnakeCaseKeys(res.body);
    const data = res.body.data;
    assert.equal(data.recipe_id, 'tofu-kimchi');
    assert.equal(data.recipe_name, '두부김치');
    assert.ok(isIsoUtc(data.completed_at));

    assert.deepEqual(
      data.removed_ingredients.map((item: any) => item.name),
      ['두부', '김치', '대파'],
    );
    assert.deepEqual(data.updated_ingredients.map((item: any) => [item.name, item.previous_amount, item.amount]), [
      ['돼지고기', 300, 150],
    ]);
    assert.deepEqual(
      data.used_ingredients.map((item: any) => [item.name, item.action]),
      [
        ['두부', 'removed'],
        ['김치', 'removed'],
        ['돼지고기', 'decreased'],
        ['대파', 'removed'],
      ],
    );
    // 참기름은 냉장고에 없으므로 차감 대상이 아니다
    assert.equal(data.used_ingredients.some((item: any) => item.name === '참기름'), false);

    assert.equal(data.summary.total_count, 9);
    assert.equal(data.summary.expiring_soon_count, 1);
    assert.equal(data.summary.cookable_recipe_count, 1);
    // 두부·김치·대파가 빠져 두부김치(부족 3)·제육볶음(부족 3)·김치찌개(부족 4)·두부조림(부족 3)은 far,
    // 계란말이·양파 달걀국·파개장·버섯 크림파스타 4개가 almost, 감자 우유 수프 1개가 possible
    assert.deepEqual(data.recipe_counts, { ready: 1, almost: 4 });
    assert.deepEqual(data.summary.recipe_counts, { ready: 1, almost: 4 });

    const after = await jsonRequest(app, 'GET', '/v1/ingredients?limit=50');
    assert.equal(after.body.data.length, 9);
    const afterNames = after.body.data.map((item: any) => item.name);
    for (const removedName of ['두부', '김치', '대파']) {
      assert.equal(afterNames.includes(removedName), false, `${removedName} 은 삭제되어야 합니다.`);
    }
    const pork = after.body.data.find((item: any) => item.id === beforeIds.get('돼지고기'));
    assert.equal(pork.amount, 150);
    assert.equal(pork.unit, 'g');
    assert.equal(after.body.summary.expiring_soon_count, 1);

    // 같은 레시피를 다시 완성하면 부족 재료 때문에 422
    const again = await jsonRequest(app, 'POST', '/v1/recipes/tofu-kimchi/complete');
    assert.equal(again.statusCode, 422);
    const error = assertErrorEnvelope(again.body, { statusCode: 422, code: 'RECIPE_NOT_COOKABLE' });
    assert.deepEqual(
      error.details.missing_ingredients.map((item: any) => item.name),
      ['두부', '김치', '대파'],
    );
  } finally {
    await app.close();
  }
});

test('재료가 부족한 레시피 완료 → 422 RECIPE_NOT_COOKABLE + 부족 재료, 없는 레시피 → 404', async () => {
  const app = await createTestServer();
  try {
    const res = await jsonRequest(app, 'POST', '/v1/recipes/pa-gaejang/complete');
    assert.equal(res.statusCode, 422);
    const error = assertErrorEnvelope(res.body, { statusCode: 422, code: 'RECIPE_NOT_COOKABLE' });
    assert.equal(error.details.recipe_id, 'pa-gaejang');
    assert.deepEqual(error.details.missing_ingredients, [{ name: '고사리', amount: 100, unit: 'g' }]);

    // 실패 시 냉장고는 그대로
    const list = await jsonRequest(app, 'GET', '/v1/ingredients?limit=50');
    assert.equal(list.body.data.length, 12);

    const missing = await jsonRequest(app, 'POST', '/v1/recipes/no-such-recipe/complete');
    assert.equal(missing.statusCode, 404);
    assertErrorEnvelope(missing.body, { statusCode: 404, code: 'RECIPE_NOT_FOUND' });
  } finally {
    await app.close();
  }
});
