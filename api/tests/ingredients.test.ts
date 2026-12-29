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

test('초기 냉장고 12개 · 유통기한 임박 2개 · 바로 가능 5 / 거의 가능 4', async () => {
  const app = await createTestServer();
  try {
    const res = await app.inject({ method: 'GET', url: '/v1/ingredients?limit=50' });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assertSnakeCaseKeys(body);
    assert.equal(body.data.length, 12);
    assert.equal(body.next_cursor, null);
    assert.deepEqual(body.summary, {
      total_count: 12,
      expiring_soon_count: 2,
      cookable_recipe_count: 5,
      recipe_counts: { ready: 5, almost: 4 },
    });

    const today = todayKst();
    const [milk, tofu, egg] = body.data;
    assert.equal(milk.name, '우유');
    assert.equal(milk.d_day, 1);
    assert.equal(milk.expires_on, addDays(today, 1));
    assert.equal(milk.is_expiring_soon, true);
    assert.equal(milk.amount, 1);
    assert.equal(milk.unit, '팩');
    assert.equal(tofu.name, '두부');
    assert.equal(tofu.d_day, 2);
    assert.equal(tofu.expires_on, addDays(today, 2));
    assert.equal(tofu.is_expiring_soon, true);
    assert.equal(egg.name, '계란');
    assert.equal(egg.amount, 6);
    assert.equal(egg.unit, '개');
    assert.equal(egg.expires_on, null);
    assert.equal(egg.d_day, null);
    assert.equal(egg.is_expiring_soon, false);
    assert.equal(milk.status, 'ACTIVE');
    assert.equal(milk.deleted_at, null);
    assert.ok(isIsoUtc(milk.created_at));
    assert.ok(isIsoUtc(milk.updated_at));

    // 나머지 보관 재료 순서 (selectFood INITIAL_FRIDGE 순)
    assert.deepEqual(
      body.data.slice(2).map((item: any) => item.name),
      ['계란', '양파', '대파', '돼지고기', '김치', '버섯', '감자', '애호박', '당근', '양배추'],
    );
  } finally {
    await app.close();
  }
});

test('expiring_soon=true 필터 → 유통기한 임박한 우유(D-1)·두부(D-2)만 반환', async () => {
  const app = await createTestServer();
  try {
    const res = await app.inject({ method: 'GET', url: '/v1/ingredients?expiring_soon=true' });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.deepEqual(
      body.data.map((item: any) => [item.name, item.d_day]),
      [
        ['우유', 1],
        ['두부', 2],
      ],
    );
    assert.equal(body.next_cursor, null);
    // 요약 메타는 필터와 무관하게 냉장고 전체 기준
    assert.equal(body.summary.total_count, 12);
    assert.equal(body.summary.expiring_soon_count, 2);
    assert.equal(body.summary.cookable_recipe_count, 5);
  } finally {
    await app.close();
  }
});

test('POST /v1/ingredients → 직접 추가, 고사리 추가 시 파개장이 바로 가능해진다', async () => {
  const app = await createTestServer();
  try {
    const today = todayKst();
    const created = await jsonRequest(app, 'POST', '/v1/ingredients', {
      name: '고사리',
      amount: 100,
      unit: 'g',
      expires_on: addDays(today, 5),
    });
    assert.equal(created.statusCode, 201);
    assertSnakeCaseKeys(created.body);
    const item = created.body.data;
    assert.equal(item.name, '고사리');
    assert.equal(item.amount, 100);
    assert.equal(item.unit, 'g');
    assert.equal(item.d_day, 5);
    assert.equal(item.is_expiring_soon, false);
    assert.equal(item.status, 'ACTIVE');
    assert.equal(created.body.summary.total_count, 13);
    assert.equal(created.body.summary.cookable_recipe_count, 6);
    assert.deepEqual(created.body.summary.recipe_counts, { ready: 6, almost: 3 });

    // expires_on 없이 추가 → d_day null
    const noExpiry = await jsonRequest(app, 'POST', '/v1/ingredients', {
      name: '고춧가루',
      amount: 1,
      unit: '큰술',
    });
    assert.equal(noExpiry.statusCode, 201);
    assert.equal(noExpiry.body.data.expires_on, null);
    assert.equal(noExpiry.body.data.d_day, null);
    // 고춧가루 추가로 두부조림도 가능해진다
    assert.deepEqual(noExpiry.body.summary.recipe_counts, { ready: 7, almost: 2 });
  } finally {
    await app.close();
  }
});

test('잘못된 입력 → 400 VALIDATION_ERROR', async () => {
  const app = await createTestServer();
  try {
    const cases: Array<Record<string, unknown>> = [
      { name: '', amount: 1, unit: '개' },
      { name: '두부', amount: 0, unit: '개' },
      { name: '두부', amount: -3, unit: '개' },
      { name: '두부', amount: '많이', unit: '개' },
      { name: '두부', amount: 1, unit: '스푼' },
      { name: '두부', amount: 1, unit: '개', expires_on: '2026-02-30' },
      { name: '두부', amount: 1, unit: '개', expires_on: '20260101' },
      { name: '두부' },
    ];
    for (const payload of cases) {
      const res = await jsonRequest(app, 'POST', '/v1/ingredients', payload);
      assert.equal(res.statusCode, 400, JSON.stringify(payload));
      assertErrorEnvelope(res.body, { statusCode: 400, code: 'VALIDATION_ERROR' });
    }

    const invalidJson = await app.inject({
      method: 'POST',
      url: '/v1/ingredients',
      headers: { 'content-type': 'application/json' },
      payload: '{"name": "두부",',
    });
    assert.equal(invalidJson.statusCode, 400);
    assertErrorEnvelope(invalidJson.json(), { statusCode: 400, code: 'VALIDATION_ERROR' });
  } finally {
    await app.close();
  }
});

test('같은 이름의 재료가 있으면 409 INGREDIENT_ALREADY_EXISTS', async () => {
  const app = await createTestServer();
  try {
    const res = await jsonRequest(app, 'POST', '/v1/ingredients', {
      name: '두부',
      amount: 2,
      unit: '모',
    });
    assert.equal(res.statusCode, 409);
    const error = assertErrorEnvelope(res.body, { statusCode: 409, code: 'INGREDIENT_ALREADY_EXISTS' });
    assert.equal(error.details.name, '두부');
    assert.equal(typeof error.details.existing_id, 'string');
  } finally {
    await app.close();
  }
});

test('PATCH /v1/ingredients/:id → 이름·수량·단위·유통기한 수정', async () => {
  const app = await createTestServer();
  try {
    const list = await jsonRequest(app, 'GET', '/v1/ingredients?limit=50');
    const carrot = list.body.data.find((item: any) => item.name === '당근');

    const today = todayKst();
    const patched = await jsonRequest(app, 'PATCH', `/v1/ingredients/${carrot.id}`, {
      name: '오이',
      amount: 3,
      unit: '개',
      expires_on: addDays(today, 1),
    });
    assert.equal(patched.statusCode, 200);
    assert.equal(patched.body.data.id, carrot.id);
    assert.equal(patched.body.data.name, '오이');
    assert.equal(patched.body.data.amount, 3);
    assert.equal(patched.body.data.d_day, 1);
    assert.equal(patched.body.data.is_expiring_soon, true);
    assert.equal(patched.body.summary.total_count, 12);
    assert.equal(patched.body.summary.expiring_soon_count, 3);
    assert.ok(patched.body.data.updated_at >= carrot.updated_at);

    // expires_on: null → 유통기한 지우기
    const cleared = await jsonRequest(app, 'PATCH', `/v1/ingredients/${carrot.id}`, {
      expires_on: null,
    });
    assert.equal(cleared.statusCode, 200);
    assert.equal(cleared.body.data.expires_on, null);
    assert.equal(cleared.body.data.d_day, null);
    assert.equal(cleared.body.summary.expiring_soon_count, 2);

    // 기존 다른 재료 이름으로 바꾸면 409
    const clash = await jsonRequest(app, 'PATCH', `/v1/ingredients/${carrot.id}`, { name: '두부' });
    assert.equal(clash.statusCode, 409);
    assertErrorEnvelope(clash.body, { statusCode: 409, code: 'INGREDIENT_ALREADY_EXISTS' });

    // 변경 필드 없음 → 400
    const empty = await jsonRequest(app, 'PATCH', `/v1/ingredients/${carrot.id}`, {});
    assert.equal(empty.statusCode, 400);
    assertErrorEnvelope(empty.body, { statusCode: 400, code: 'VALIDATION_ERROR' });

    // 없는 id → 404, uuid 형식 오류 → 400
    const missing = await jsonRequest(
      app,
      'PATCH',
      '/v1/ingredients/99999999-9999-4999-8999-999999999999',
      { amount: 2 },
    );
    assert.equal(missing.statusCode, 404);
    assertErrorEnvelope(missing.body, { statusCode: 404, code: 'INGREDIENT_NOT_FOUND' });

    const badId = await jsonRequest(app, 'PATCH', '/v1/ingredients/not-a-uuid', { amount: 2 });
    assert.equal(badId.statusCode, 400);
    assertErrorEnvelope(badId.body, { statusCode: 400, code: 'VALIDATION_ERROR' });
  } finally {
    await app.close();
  }
});

test('DELETE /v1/ingredients/:id → 소프트 삭제(status=DELETED, deleted_at)', async () => {
  const app = await createTestServer();
  try {
    const list = await jsonRequest(app, 'GET', '/v1/ingredients?limit=50');
    const cabbage = list.body.data.find((item: any) => item.name === '양배추');

    const removed = await jsonRequest(app, 'DELETE', `/v1/ingredients/${cabbage.id}`);
    assert.equal(removed.statusCode, 200);
    assert.equal(removed.body.data.status, 'DELETED');
    assert.ok(isIsoUtc(removed.body.data.deleted_at));
    assert.equal(removed.body.summary.total_count, 11);

    const after = await jsonRequest(app, 'GET', '/v1/ingredients?limit=50');
    assert.equal(after.body.data.length, 11);
    assert.equal(
      after.body.data.some((item: any) => item.id === cabbage.id),
      false,
    );

    // 이미 삭제된 재료는 다시 삭제/수정할 수 없다
    const again = await jsonRequest(app, 'DELETE', `/v1/ingredients/${cabbage.id}`);
    assert.equal(again.statusCode, 404);
    assertErrorEnvelope(again.body, { statusCode: 404, code: 'INGREDIENT_NOT_FOUND' });

    const patchDeleted = await jsonRequest(app, 'PATCH', `/v1/ingredients/${cabbage.id}`, {
      amount: 2,
    });
    assert.equal(patchDeleted.statusCode, 404);
  } finally {
    await app.close();
  }
});
