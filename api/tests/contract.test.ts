import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEMO_USER_ID,
  assertErrorEnvelope,
  assertSnakeCaseKeys,
  assertSuccessEnvelope,
  createTestServer,
  jsonRequest,
} from './helpers.js';

test('없는 경로 → 404 NOT_FOUND 오류 봉투', async () => {
  const app = await createTestServer();
  try {
    const res = await app.inject({ method: 'GET', url: '/v1/does-not-exist?x=1' });
    assert.equal(res.statusCode, 404);
    const body = res.json();
    const error = assertErrorEnvelope(body, { statusCode: 404, code: 'NOT_FOUND' });
    assert.equal(error.details.method, 'GET');
    assert.equal(error.details.path, '/v1/does-not-exist');
    assertSnakeCaseKeys(body);
  } finally {
    await app.close();
  }
});

test('offset 파라미터는 400 INVALID_QUERY 로 거부한다 (ingredients · recipes)', async () => {
  const app = await createTestServer();
  try {
    for (const url of ['/v1/ingredients?offset=10', '/v1/recipes?tab=ready&offset=5']) {
      const res = await app.inject({ method: 'GET', url });
      assert.equal(res.statusCode, 400, url);
      const error = assertErrorEnvelope(res.json(), { statusCode: 400, code: 'INVALID_QUERY' });
      assert.equal(error.details.param, 'offset');
      assert.deepEqual(error.details.allowed, ['cursor', 'limit']);
    }
  } finally {
    await app.close();
  }
});

test('limit 검증: 1~50 정수만 허용 · 기본 20', async () => {
  const app = await createTestServer();
  try {
    const ok = await app.inject({ method: 'GET', url: '/v1/ingredients?limit=50' });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().data.length, 12);
    assert.equal(ok.json().next_cursor, null);

    for (const bad of ['51', '0', 'abc', '1.5', '-1', '']) {
      const res = await app.inject({ method: 'GET', url: `/v1/ingredients?limit=${bad}` });
      assert.equal(res.statusCode, 400, `limit=${bad}`);
      const error = assertErrorEnvelope(res.json(), { statusCode: 400, code: 'VALIDATION_ERROR' });
      assert.equal(error.details.issues[0].path, 'limit');
    }
  } finally {
    await app.close();
  }
});

test('커서 페이지네이션: 초기 냉장고 12개를 limit=5 로 5+5+2 로 나눠 받는다', async () => {
  const app = await createTestServer();
  try {
    const expectedPages = [
      ['우유', '두부', '계란', '양파', '대파'],
      ['돼지고기', '김치', '버섯', '감자', '애호박'],
      ['당근', '양배추'],
    ];
    let cursor: string | null = null;
    const collected: string[] = [];

    for (let pageIndex = 0; pageIndex < expectedPages.length; pageIndex += 1) {
      const url: string =
        '/v1/ingredients?limit=5' + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : '');
      const res: any = await app.inject({ method: 'GET', url });
      assert.equal(res.statusCode, 200);
      const body = res.json();
      assertSuccessEnvelope(body);
      assertSnakeCaseKeys(body);
      const names = body.data.map((item: any) => item.name);
      assert.deepEqual(names, expectedPages[pageIndex]);
      collected.push(...names);
      const isLast = pageIndex === expectedPages.length - 1;
      if (isLast) {
        assert.equal(body.next_cursor, null);
      } else {
        assert.equal(typeof body.next_cursor, 'string');
        assert.ok(body.next_cursor.length > 0);
      }
      cursor = body.next_cursor;
    }

    assert.equal(collected.length, 12);
    assert.equal(new Set(collected).size, 12);
  } finally {
    await app.close();
  }
});

test('잘못된 cursor → 400 VALIDATION_ERROR (path=cursor)', async () => {
  const app = await createTestServer();
  try {
    for (const bad of ['not-a-cursor', 'eyJ2IjoyfQ', encodeURIComponent('{"v":1,"k":"recipes","a":"x"}')]) {
      const res = await app.inject({ method: 'GET', url: `/v1/ingredients?cursor=${bad}` });
      assert.equal(res.statusCode, 400, bad);
      const error = assertErrorEnvelope(res.json(), { statusCode: 400, code: 'VALIDATION_ERROR' });
      assert.equal(error.details.issues[0].path, 'cursor');
    }
  } finally {
    await app.close();
  }
});

test('성공 응답은 snake_case · data 봉투, 목록은 next_cursor 포함', async () => {
  const app = await createTestServer();
  try {
    const ingredients = await app.inject({ method: 'GET', url: '/v1/ingredients' });
    assert.equal(ingredients.statusCode, 200);
    const ingredientsBody = ingredients.json();
    assertSuccessEnvelope(ingredientsBody);
    assert.ok(Array.isArray(ingredientsBody.data));
    assert.equal(ingredientsBody.next_cursor, null);
    assertSnakeCaseKeys(ingredientsBody);
    assert.equal(ingredientsBody.summary.total_count, 12);
    assert.equal(ingredientsBody.summary.expiring_soon_count, 2);
    assert.equal(ingredientsBody.summary.cookable_recipe_count, 5);

    const recipes = await app.inject({ method: 'GET', url: '/v1/recipes?tab=ready' });
    assert.equal(recipes.statusCode, 200);
    const recipesBody = recipes.json();
    assertSuccessEnvelope(recipesBody);
    assert.equal(recipesBody.next_cursor, null);
    assertSnakeCaseKeys(recipesBody);
    assert.deepEqual(recipesBody.counts, { ready: 5, almost: 4 });

    const detail = await app.inject({ method: 'GET', url: '/v1/recipes/tofu-kimchi' });
    assert.equal(detail.statusCode, 200);
    assertSnakeCaseKeys(detail.json());
  } finally {
    await app.close();
  }
});

test('지원하지 않는 Content-Type → 415 UNSUPPORTED_MEDIA_TYPE', async () => {
  const app = await createTestServer();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/ingredients',
      headers: { 'content-type': 'application/xml' },
      payload: '<ingredient><name>두부</name></ingredient>',
    });
    assert.equal(res.statusCode, 415);
    assertErrorEnvelope(res.json(), { statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE' });
  } finally {
    await app.close();
  }
});

test('demo 모드: 클라이언트가 보낸 user_id 는 무시하고 데모 사용자로 처리한다', async () => {
  const app = await createTestServer();
  try {
    const created = await jsonRequest(app, 'POST', '/v1/ingredients', {
      name: '고사리',
      amount: 100,
      unit: 'g',
      user_id: '11111111-1111-4111-8111-111111111111',
    });
    assert.equal(created.statusCode, 201);
    assert.equal('user_id' in created.body.data, false);
    assert.equal(created.body.data.name, '고사리');

    const list = await app.inject({ method: 'GET', url: '/v1/ingredients?limit=50' });
    const names = list.json().data.map((item: any) => item.name);
    assert.ok(names.includes('고사리'));
    assert.equal(names.length, 13);
    assert.equal(list.json().summary.total_count, 13);
  } finally {
    await app.close();
  }
});

test('supabase 인증 모드: 토큰 없음/무효는 401, 유효 토큰은 사용자별 저장소로 격리', async () => {
  const userA = '22222222-2222-4222-8222-222222222222';
  const userB = '33333333-3333-4333-8333-333333333333';
  const app = await createTestServer({
    config: { authMode: 'supabase' },
    tokenVerifier: async (token) => {
      if (token === 'token-a') return { id: userA };
      if (token === 'token-b') return { id: userB };
      throw new Error('invalid token');
    },
  });
  try {
    // 공개 경로는 토큰 없이 동작
    const health = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(health.statusCode, 200);
    const meta = await app.inject({ method: 'GET', url: '/v1/meta/app-config' });
    assert.equal(meta.statusCode, 200);
    assert.equal(meta.json().data.auth_mode, 'supabase');

    const noToken = await app.inject({ method: 'GET', url: '/v1/ingredients' });
    assert.equal(noToken.statusCode, 401);
    assertErrorEnvelope(noToken.json(), { statusCode: 401, code: 'UNAUTHORIZED' });

    const badToken = await app.inject({
      method: 'GET',
      url: '/v1/ingredients',
      headers: { authorization: 'Bearer wrong' },
    });
    assert.equal(badToken.statusCode, 401);
    assertErrorEnvelope(badToken.json(), { statusCode: 401, code: 'UNAUTHORIZED' });

    // 사용자 A 가 두부김치를 요리해도 사용자 B 냉장고는 그대로다
    const complete = await app.inject({
      method: 'POST',
      url: '/v1/recipes/tofu-kimchi/complete',
      headers: { authorization: 'Bearer token-a' },
    });
    assert.equal(complete.statusCode, 200);
    assert.equal(complete.json().data.summary.total_count, 9);

    const listB = await app.inject({
      method: 'GET',
      url: '/v1/ingredients?limit=50',
      headers: { authorization: 'Bearer token-b' },
    });
    assert.equal(listB.statusCode, 200);
    assert.equal(listB.json().data.length, 12);
    assert.equal(listB.json().summary.cookable_recipe_count, 5);
  } finally {
    await app.close();
  }
});

test('supabase 인증 모드인데 검증 설정이 없으면 503 AUTH_NOT_CONFIGURED (fail-closed)', async () => {
  const app = await createTestServer({ config: { authMode: 'supabase' } });
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/ingredients',
      headers: { authorization: 'Bearer some-token' },
    });
    assert.equal(res.statusCode, 503);
    assertErrorEnvelope(res.json(), { statusCode: 503, code: 'AUTH_NOT_CONFIGURED' });
  } finally {
    await app.close();
  }
});

test('기본 데모 사용자 id 는 고정 UUID', () => {
  assert.equal(DEMO_USER_ID, '00000000-0000-4000-8000-000000000001');
});
