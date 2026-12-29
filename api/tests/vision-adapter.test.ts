import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AppError } from '../src/lib/errors.js';
import { OpenAiVisionAdapter } from '../src/services/vision/openai-vision-adapter.js';
import {
  assertErrorEnvelope,
  createTestServer,
  makeFakeImage,
  multipartPayload,
} from './helpers.js';

test('OpenAiVisionAdapter: confidence < 0.8 은 needs_review, 단위 보정, 이미지·키는 요청에만 사용', async () => {
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;
  const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(url);
    capturedInit = init;
    const content = JSON.stringify({
      items: [
        { name: '두부', amount: 1, unit: '모', confidence: 0.95 },
        { name: '버섯', amount: 1, unit: '스푼', confidence: 0.4 },
        { name: '감자' },
      ],
    });
    return new Response(
      JSON.stringify({ choices: [{ message: { content } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;

  const adapter = new OpenAiVisionAdapter({ apiKey: 'test-key', model: 'gpt-test', fetchImpl: fakeFetch });
  const items = await adapter.analyze([{ buffer: makeFakeImage(64), mimeType: 'image/jpeg' }]);

  assert.equal(capturedUrl, 'https://api.openai.com/v1/chat/completions');
  const headers = capturedInit?.headers as Record<string, string>;
  assert.equal(headers.Authorization, 'Bearer test-key');
  const sentBody = JSON.parse(String(capturedInit?.body));
  assert.equal(sentBody.model, 'gpt-test');
  assert.ok(JSON.stringify(sentBody).includes('data:image/jpeg;base64,'));

  assert.deepEqual(items, [
    { name: '두부', amount: 1, unit: '모', needsReview: false },
    // 지원하지 않는 단위는 '개' 로 보정, confidence 낮음 → 확인 필요
    { name: '버섯', amount: 1, unit: '개', needsReview: true },
    // confidence 없음 → 확인 필요, 수량 기본 1
    { name: '감자', amount: 1, unit: '개', needsReview: true },
  ]);
});

test('OpenAiVisionAdapter: 키 없음 → VISION_NOT_CONFIGURED, 업스트림 오류 → VISION_UPSTREAM_ERROR', async () => {
  const noKey = new OpenAiVisionAdapter({ apiKey: '', model: 'gpt-test' });
  await assert.rejects(
    () => noKey.analyze([{ buffer: makeFakeImage(16), mimeType: 'image/jpeg' }]),
    (error: unknown) => error instanceof AppError && error.code === 'VISION_NOT_CONFIGURED' && error.statusCode === 503,
  );

  const upstreamError = new OpenAiVisionAdapter({
    apiKey: 'test-key',
    model: 'gpt-test',
    fetchImpl: (async () => new Response('nope', { status: 500 })) as typeof fetch,
  });
  await assert.rejects(
    () => upstreamError.analyze([{ buffer: makeFakeImage(16), mimeType: 'image/jpeg' }]),
    (error: unknown) =>
      error instanceof AppError && error.code === 'VISION_UPSTREAM_ERROR' && error.statusCode === 502,
  );
});

test('VISION_PROVIDER=openai 이고 키가 없으면 API 는 503 VISION_NOT_CONFIGURED (이미지 버퍼는 파기)', async () => {
  const app = await createTestServer({ config: { visionProvider: 'openai', openaiApiKey: null } });
  try {
    const { payload, headers } = await multipartPayload([
      { name: 'images', filename: 'fridge.jpg', mimeType: 'image/jpeg', buffer: makeFakeImage(64) },
    ]);
    const res = await app.inject({ method: 'POST', url: '/v1/fridge-scans', headers, payload });
    assert.equal(res.statusCode, 503);
    assertErrorEnvelope(res.json(), { statusCode: 503, code: 'VISION_NOT_CONFIGURED' });
    assert.equal(/base64|data:image/i.test(res.body), false);
  } finally {
    await app.close();
  }
});
