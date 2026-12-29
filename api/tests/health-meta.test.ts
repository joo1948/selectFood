import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertSnakeCaseKeys, assertSuccessEnvelope, createTestServer } from './helpers.js';

test('GET /health → { data: { status: "ok", app_name } }', async () => {
  const app = await createTestServer();
  try {
    const res = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.deepEqual(body, { data: { status: 'ok', app_name: 'selectFood' } });
  } finally {
    await app.close();
  }
});

test('APP_NAME 설정이 /health 와 app-config 에 반영된다', async () => {
  const app = await createTestServer({ config: { appName: 'selectFood-dev' } });
  try {
    const health = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(health.json().data.app_name, 'selectFood-dev');
    const meta = await app.inject({ method: 'GET', url: '/v1/meta/app-config' });
    assert.equal(meta.json().data.app_name, 'selectFood-dev');
  } finally {
    await app.close();
  }
});

test('GET /v1/meta/app-config → 필터·단위·페이지네이션·업로드 메타', async () => {
  const app = await createTestServer();
  try {
    const res = await app.inject({ method: 'GET', url: '/v1/meta/app-config' });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assertSuccessEnvelope(body);
    assertSnakeCaseKeys(body);

    const meta = body.data;
    assert.equal(meta.app_name, 'selectFood');
    assert.equal(meta.api_version, 'v1');
    assert.equal(meta.auth_mode, 'demo');
    assert.equal(meta.timezone, 'Asia/Seoul');
    assert.equal(meta.date_format, 'YYYY-MM-DD');
    assert.equal(meta.expiring_days_threshold, 3);

    // selectFood helpers.js FILTERS 와 동일한 4종
    assert.deepEqual(
      meta.filters.map((filter: any) => filter.id),
      ['time15', 'one', 'korean', 'diet'],
    );
    assert.deepEqual(
      meta.filters.map((filter: any) => filter.label),
      ['15분 이내', '1인분', '한식', '다이어트'],
    );
    assert.deepEqual(
      meta.filters.map((filter: any) => filter.tag),
      ['15분_이내', '1인분', '한식', '다이어트'],
    );

    for (const unit of ['개', '모', '단', '통', '팩', '봉', '입', '대', '포기', '큰술', 'g', 'ml']) {
      assert.ok(meta.supported_units.includes(unit), `지원 단위에 ${unit} 이 있어야 합니다.`);
      assert.ok(meta.count_units.includes(unit) || unit === 'g' || unit === 'ml');
    }

    assert.deepEqual(meta.recipe_tabs, [
      { id: 'ready', label: '바로 가능' },
      { id: 'almost', label: '거의 가능' },
    ]);
    assert.deepEqual(meta.shopping_malls, ['쿠팡', '마켓컬리', 'G마켓', '기타 쇼핑몰']);
    assert.equal(meta.pagination.default_limit, 20);
    assert.equal(meta.pagination.max_limit, 50);
    assert.equal(meta.pagination.offset_supported, false);
    assert.equal(meta.uploads.storage, 'memory_only');
    assert.ok(meta.uploads.accepted_image_types.includes('image/jpeg'));
    assert.equal(meta.vision_provider, 'mock');
  } finally {
    await app.close();
  }
});
