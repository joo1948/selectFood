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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

test('POST /v1/fridge-scans → 이미지 2장 인식 결과 9개 · original_destroyed_at · needs_review', async () => {
  const app = await createTestServer();
  try {
    const startedAt = Date.now();
    const { payload, headers } = await multipartPayload([
      { name: 'source', value: 'camera' },
      { name: 'images', filename: 'fridge-1.jpg', mimeType: 'image/jpeg', buffer: makeFakeImage(512) },
      { name: 'images', filename: 'fridge-2.jpg', mimeType: 'image/jpeg', buffer: makeFakeImage(1024) },
    ]);

    const res = await app.inject({ method: 'POST', url: '/v1/fridge-scans', headers, payload });
    assert.equal(res.statusCode, 201);
    const body = res.json();
    assertSnakeCaseKeys(body);
    const scan = body.data;

    assert.match(scan.id, UUID_RE);
    assert.equal(scan.status, 'ANALYZED');
    assert.equal(scan.source, 'camera');
    assert.equal(scan.photo_count, 2);
    assert.equal(scan.vision_provider, 'mock');
    assert.ok(isIsoUtc(scan.original_destroyed_at));
    const destroyedMs = Date.parse(scan.original_destroyed_at);
    assert.ok(destroyedMs >= startedAt && destroyedMs <= Date.now() + 1000);
    assert.equal(scan.committed_at, null);
    assert.equal(scan.item_count, 9);
    assert.equal(scan.needs_review_count, 2);

    // selectFood RECOGNIZED_ITEMS 9개와 정확히 같은 순서·이름·수량·단위
    assert.deepEqual(
      scan.items.map((item: any) => [item.name, item.amount, item.unit]),
      [
        ['계란', 6, '개'],
        ['우유', 1, '팩'],
        ['양파', 2, '개'],
        ['대파', 1, '단'],
        ['두부', 1, '모'],
        ['돼지고기', 300, 'g'],
        ['김치', 1, '통'],
        ['버섯', 1, '팩'],
        ['감자', 2, '개'],
      ],
    );
    assert.deepEqual(
      scan.items.filter((item: any) => item.needs_review).map((item: any) => item.name),
      ['김치', '버섯'],
    );
    for (const item of scan.items) {
      assert.match(item.id, UUID_RE);
      assert.equal(item.origin, 'VISION');
      assert.equal(item.status, 'ACTIVE');
    }

    // 원본 이미지(바이너리·base64·URL)는 응답 어디에도 없다
    const raw = res.body;
    assert.equal(/base64/i.test(raw), false);
    assert.equal(/data:image/i.test(raw), false);
    assert.equal(/fridge-1\.jpg/.test(raw), false);
    assert.equal(/"url"/.test(raw), false);

    // GET 으로 같은 분석 결과 조회
    const fetched = await jsonRequest(app, 'GET', `/v1/fridge-scans/${scan.id}`);
    assert.equal(fetched.statusCode, 200);
    assert.deepEqual(fetched.body.data, scan);
  } finally {
    await app.close();
  }
});

test('인식 항목 수정 · 삭제 표시 · 직접 추가 → commit 시 냉장고 갱신', async () => {
  const app = await createTestServer();
  try {
    const { payload, headers } = await multipartPayload([
      { name: 'source', value: 'gallery' },
      { name: 'image', filename: 'fridge.jpg', mimeType: 'image/jpeg', buffer: makeFakeImage(512) },
    ]);
    const created = await app.inject({ method: 'POST', url: '/v1/fridge-scans', headers, payload });
    assert.equal(created.statusCode, 201);
    const scan = created.json().data;
    assert.equal(scan.source, 'gallery');
    assert.equal(scan.photo_count, 1);

    const itemByName = (name: string) => scan.items.find((item: any) => item.name === name);

    // 1) 버섯 수량을 2팩으로 고치면 "확인 필요" 가 자동으로 해제된다
    const mushroom = itemByName('버섯');
    const patched = await jsonRequest(
      app,
      'PATCH',
      `/v1/fridge-scans/${scan.id}/items/${mushroom.id}`,
      { amount: 2 },
    );
    assert.equal(patched.statusCode, 200);
    const patchedMushroom = patched.body.data.items.find((item: any) => item.id === mushroom.id);
    assert.equal(patchedMushroom.amount, 2);
    assert.equal(patchedMushroom.needs_review, false);
    assert.equal(patched.body.data.needs_review_count, 1);

    // 2) 감자는 삭제 표시(소프트 삭제) → 목록에서 빠진다
    const potato = itemByName('감자');
    const deleted = await jsonRequest(
      app,
      'PATCH',
      `/v1/fridge-scans/${scan.id}/items/${potato.id}`,
      { status: 'DELETED' },
    );
    assert.equal(deleted.statusCode, 200);
    assert.equal(deleted.body.data.item_count, 8);
    assert.equal(deleted.body.data.deleted_item_count, 1);
    assert.equal(
      deleted.body.data.items.some((item: any) => item.id === potato.id),
      false,
    );

    // 3) 재료 직접 추가 (고사리 100g)
    const added = await jsonRequest(app, 'POST', `/v1/fridge-scans/${scan.id}/items`, {
      name: '고사리',
      amount: 100,
      unit: 'g',
    });
    assert.equal(added.statusCode, 201);
    assert.equal(added.body.data.item_count, 9);
    const bracken = added.body.data.items.find((item: any) => item.name === '고사리');
    assert.equal(bracken.origin, 'MANUAL');
    assert.equal(bracken.needs_review, false);
    assert.equal(bracken.amount, 100);
    assert.equal(bracken.unit, 'g');

    // 4) commit — 기존 8개는 수량·단위 갱신, 새 고사리는 추가, 삭제 표시한 감자는 건너뛴다
    const committed = await jsonRequest(app, 'POST', `/v1/fridge-scans/${scan.id}/commit`);
    assert.equal(committed.statusCode, 200);
    const commitData = committed.body.data;
    assert.equal(commitData.scan_id, scan.id);
    assert.equal(commitData.status, 'COMMITTED');
    assert.ok(isIsoUtc(commitData.committed_at));
    assert.equal(commitData.added_count, 1);
    assert.equal(commitData.updated_count, 8);
    assert.equal(commitData.saved_count, 9);
    assert.deepEqual(commitData.added_ingredients.map((item: any) => [item.name, item.amount, item.unit]), [
      ['고사리', 100, 'g'],
    ]);
    assert.equal(commitData.updated_ingredients.length, 8);
    const updatedMushroom = commitData.updated_ingredients.find((item: any) => item.name === '버섯');
    assert.equal(updatedMushroom.previous_amount, 1);
    assert.equal(updatedMushroom.amount, 2);
    assert.equal(updatedMushroom.unit, '팩');

    // 냉장고: 12개 + 고사리 1개 = 13개, 고사리 추가로 파개장이 가능해져 바로 가능 6 / 거의 가능 3
    assert.equal(commitData.summary.total_count, 13);
    assert.equal(commitData.summary.cookable_recipe_count, 6);
    assert.deepEqual(commitData.summary.recipe_counts, { ready: 6, almost: 3 });
    assert.deepEqual(commitData.recipe_counts, { ready: 6, almost: 3 });

    const fridge = await jsonRequest(app, 'GET', '/v1/ingredients?limit=50');
    assert.equal(fridge.body.data.length, 13);
    const byName = new Map(fridge.body.data.map((item: any) => [item.name, item]));
    assert.equal((byName.get('버섯') as any).amount, 2);
    assert.equal((byName.get('고사리') as any).amount, 100);
    assert.equal((byName.get('고사리') as any).unit, 'g');
    // 삭제 표시는 이 인식 결과에서만 빼는 것이므로 감자는 그대로 남아 있다
    assert.equal((byName.get('감자') as any).amount, 2);
    assert.equal((byName.get('두부') as any).amount, 1);

    // commit 후에는 수정·추가·재commit 모두 409
    const patchAfter = await jsonRequest(
      app,
      'PATCH',
      `/v1/fridge-scans/${scan.id}/items/${mushroom.id}`,
      { amount: 3 },
    );
    assert.equal(patchAfter.statusCode, 409);
    assertErrorEnvelope(patchAfter.body, { statusCode: 409, code: 'FRIDGE_SCAN_ALREADY_COMMITTED' });

    const addAfter = await jsonRequest(app, 'POST', `/v1/fridge-scans/${scan.id}/items`, {
      name: '당근',
      amount: 1,
      unit: '개',
    });
    assert.equal(addAfter.statusCode, 409);

    const commitAgain = await jsonRequest(app, 'POST', `/v1/fridge-scans/${scan.id}/commit`);
    assert.equal(commitAgain.statusCode, 409);
    assertErrorEnvelope(commitAgain.body, { statusCode: 409, code: 'FRIDGE_SCAN_ALREADY_COMMITTED' });
  } finally {
    await app.close();
  }
});

test('삭제 표시한 항목은 되살릴 수 있고(A 상태 복귀), 모두 삭제하면 commit 은 422', async () => {
  const app = await createTestServer();
  try {
    const { payload, headers } = await multipartPayload([
      { name: 'images', filename: 'a.jpg', mimeType: 'image/jpeg', buffer: makeFakeImage(64) },
    ]);
    const scan = (await app.inject({ method: 'POST', url: '/v1/fridge-scans', headers, payload })).json()
      .data;
    const first = scan.items[0];

    const deleted = await jsonRequest(
      app,
      'PATCH',
      `/v1/fridge-scans/${scan.id}/items/${first.id}`,
      { status: 'DELETED' },
    );
    assert.equal(deleted.body.data.item_count, 8);

    const restored = await jsonRequest(
      app,
      'PATCH',
      `/v1/fridge-scans/${scan.id}/items/${first.id}`,
      { status: 'ACTIVE' },
    );
    assert.equal(restored.body.data.item_count, 9);
    assert.equal(restored.body.data.deleted_item_count, 0);

    for (const item of restored.body.data.items) {
      const res = await jsonRequest(
        app,
        'PATCH',
        `/v1/fridge-scans/${scan.id}/items/${item.id}`,
        { status: 'DELETED' },
      );
      assert.equal(res.statusCode, 200);
    }
    const commit = await jsonRequest(app, 'POST', `/v1/fridge-scans/${scan.id}/commit`);
    assert.equal(commit.statusCode, 422);
    assertErrorEnvelope(commit.body, { statusCode: 422, code: 'NO_SCAN_ITEMS_TO_COMMIT' });
  } finally {
    await app.close();
  }
});

test('업로드 검증: Content-Type · 파일 형식 · 장수 · 크기 · 없는 리소스', async () => {
  const app = await createTestServer({ config: { maxUploadBytes: 2048, maxUploadFiles: 4 } });
  try {
    // JSON(멀티파트 아님) → 415
    const jsonBody = await jsonRequest(app, 'POST', '/v1/fridge-scans', { source: 'camera' });
    assert.equal(jsonBody.statusCode, 415);
    assertErrorEnvelope(jsonBody.body, { statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE' });

    // 텍스트 파일 → 415
    const textFile = await multipartPayload([
      { name: 'images', filename: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') },
    ]);
    const textRes = await app.inject({
      method: 'POST',
      url: '/v1/fridge-scans',
      headers: textFile.headers,
      payload: textFile.payload,
    });
    assert.equal(textRes.statusCode, 415);
    assertErrorEnvelope(textRes.json(), { statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE' });

    // 파일 0장 → 400
    const noFile = await multipartPayload([{ name: 'source', value: 'camera' }]);
    const noFileRes = await app.inject({
      method: 'POST',
      url: '/v1/fridge-scans',
      headers: noFile.headers,
      payload: noFile.payload,
    });
    assert.equal(noFileRes.statusCode, 400);
    assertErrorEnvelope(noFileRes.json(), { statusCode: 400, code: 'VALIDATION_ERROR' });

    // 허용되지 않는 파일 필드 → 400
    const wrongField = await multipartPayload([
      { name: 'photo', filename: 'a.jpg', mimeType: 'image/jpeg', buffer: makeFakeImage(64) },
    ]);
    const wrongFieldRes = await app.inject({
      method: 'POST',
      url: '/v1/fridge-scans',
      headers: wrongField.headers,
      payload: wrongField.payload,
    });
    assert.equal(wrongFieldRes.statusCode, 400);
    assertErrorEnvelope(wrongFieldRes.json(), { statusCode: 400, code: 'VALIDATION_ERROR' });

    // 5장(최대 4장) → 422 TOO_MANY_FILES
    const fiveFiles = await multipartPayload(
      [1, 2, 3, 4, 5].map((index) => ({
        name: 'images',
        filename: `f${index}.jpg`,
        mimeType: 'image/jpeg',
        buffer: makeFakeImage(64),
      })),
    );
    const fiveRes = await app.inject({
      method: 'POST',
      url: '/v1/fridge-scans',
      headers: fiveFiles.headers,
      payload: fiveFiles.payload,
    });
    assert.equal(fiveRes.statusCode, 422);
    assertErrorEnvelope(fiveRes.json(), { statusCode: 422, code: 'TOO_MANY_FILES' });

    // 크기 초과 (maxUploadBytes=2048 에 4096 바이트) → 413
    const big = await multipartPayload([
      { name: 'images', filename: 'big.jpg', mimeType: 'image/jpeg', buffer: makeFakeImage(4096) },
    ]);
    const bigRes = await app.inject({
      method: 'POST',
      url: '/v1/fridge-scans',
      headers: big.headers,
      payload: big.payload,
    });
    assert.equal(bigRes.statusCode, 413);
    assertErrorEnvelope(bigRes.json(), { statusCode: 413, code: 'PAYLOAD_TOO_LARGE' });

    // 없는 scan / 잘못된 uuid
    const missing = await jsonRequest(app, 'GET', '/v1/fridge-scans/99999999-9999-4999-8999-999999999999');
    assert.equal(missing.statusCode, 404);
    assertErrorEnvelope(missing.body, { statusCode: 404, code: 'FRIDGE_SCAN_NOT_FOUND' });

    const badId = await jsonRequest(app, 'GET', '/v1/fridge-scans/not-a-uuid');
    assert.equal(badId.statusCode, 400);
    assertErrorEnvelope(badId.body, { statusCode: 400, code: 'VALIDATION_ERROR' });
  } finally {
    await app.close();
  }
});

test('PATCH 항목 검증: 빈 본문 · 잘못된 수량/단위 · 없는 항목', async () => {
  const app = await createTestServer();
  try {
    const { payload, headers } = await multipartPayload([
      { name: 'images', filename: 'a.jpg', mimeType: 'image/jpeg', buffer: makeFakeImage(64) },
    ]);
    const scan = (await app.inject({ method: 'POST', url: '/v1/fridge-scans', headers, payload })).json()
      .data;
    const item = scan.items[0];

    const empty = await jsonRequest(app, 'PATCH', `/v1/fridge-scans/${scan.id}/items/${item.id}`, {});
    assert.equal(empty.statusCode, 400);
    assertErrorEnvelope(empty.body, { statusCode: 400, code: 'VALIDATION_ERROR' });

    const badAmount = await jsonRequest(
      app,
      'PATCH',
      `/v1/fridge-scans/${scan.id}/items/${item.id}`,
      { amount: 0 },
    );
    assert.equal(badAmount.statusCode, 400);

    const badUnit = await jsonRequest(
      app,
      'PATCH',
      `/v1/fridge-scans/${scan.id}/items/${item.id}`,
      { unit: '스푼' },
    );
    assert.equal(badUnit.statusCode, 400);

    const missingItem = await jsonRequest(
      app,
      'PATCH',
      `/v1/fridge-scans/${scan.id}/items/99999999-9999-4999-8999-999999999999`,
      { amount: 2 },
    );
    assert.equal(missingItem.statusCode, 404);
    assertErrorEnvelope(missingItem.body, { statusCode: 404, code: 'FRIDGE_SCAN_ITEM_NOT_FOUND' });
  } finally {
    await app.close();
  }
});
